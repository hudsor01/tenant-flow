/**
 * @vitest-environment jsdom
 * Importing Meta Ads Manager's CSV export (phase 66.8, CAMP-03). The header
 * is Meta's own, from a real export; every name and amount is made up.
 */

import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectConsole } from "#test/utils/expect-console";
import { render } from "#test/utils/test-render";

const { rpc, toast } = vi.hoisted(() => ({
	rpc: vi.fn(),
	toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("sonner", () => ({ toast }));

import { AdSpendImport } from "../ad-spend-import";
import { parseAdSpend } from "../parse-ad-spend";

const HEADER =
	'"Reporting starts","Reporting ends","Ad name","Ad delivery","Attribution setting",Results,Reach,"Amount spent (USD)",Ends,"Campaign name","Ad set name"';
const line = (
	day: string,
	campaign: string,
	amount: string,
	{ to = day, adSet = "US 25+", ad = "Video, v1" } = {},
) =>
	`${day},${to},"${ad}",active,"7-day click, or 1-day view",,52,${amount},2027-01-04,"${campaign}","${adSet}"`;
const csv = (...lines: string[]) => [HEADER, ...lines].join("\n");

const FILE = csv(
	line("2026-12-23", "Launch", "3.6"),
	line("2026-12-22", "Launch", "4.75"),
	line("2026-12-21", "Launch", "0"),
	line("2026-12-22", "Other business", "10"),
);

const refusal = (text: string) => {
	const result = parseAdSpend(text);
	return result.ok ? "accepted" : result.message;
};

describe("reading the export", () => {
	it("reads the days, names and amounts", () => {
		for (const text of [FILE, `\uFEFF${FILE}`, FILE.replaceAll("\n", "\r\n")]) {
			const result = parseAdSpend(text);
			if (!result.ok) throw new Error(result.message);
			expect(result.spend).toMatchObject({
				from: "2026-12-21",
				to: "2026-12-23",
				campaigns: [
					{ name: "Other business", amount: 10 },
					{ name: "Launch", amount: 8.35 },
				],
			});
			expect(result.spend.rows).toHaveLength(4);
			expect(result.spend.rows[0]).toEqual({
				day: "2026-12-23",
				campaign: "Launch",
				adSet: "US 25+",
				ad: "Video, v1",
				amount: 3.6,
			});
		}
	});

	it("leaves out the summary totals row, which would double the spend", () => {
		const totals = line("2026-12-23", "", "18.35", { adSet: "", ad: "" });
		const result = parseAdSpend(`${FILE}\n${totals}`);
		expect(result.ok && result.spend.rows).toHaveLength(4);
	});

	it("refuses a file it cannot read exactly, and says what to change", () => {
		expect(refusal(FILE)).toBe("accepted");
		expect(refusal(FILE.replace('"Campaign name",', '"X",'))).toMatch(
			/missing: Campaign name\. Add it in Ads Manager/,
		);
		expect(refusal(FILE.replace("(USD)", "(EUR)"))).toMatch(/US dollars/);
		expect(
			refusal(csv(line("2026-12-21", "Launch", "8", { to: "2026-12-23" }))),
		).toMatch(/set Breakdown to Day/);
		expect(refusal(csv(line("12/23/2026", "Launch", "8")))).toMatch(
			/Row 2 has a date/,
		);
		expect(refusal(csv(line("2026-12-23", "Launch", "-8")))).toMatch(
			/Row 2 has an amount/,
		);
		expect(refusal(csv(line("2026-12-23", "", "8")))).toMatch(/Row 2 has no/);
		expect(refusal(HEADER)).toMatch(/no ads/);
		expect(refusal(`${FILE}\n2026-12-23,"cut off`)).toMatch(/damaged/);
	});
});

describe("the import dialog", () => {
	beforeEach(() => {
		rpc.mockReset();
		rpc.mockResolvedValue({ data: 2, error: null });
	});
	afterEach(cleanup);

	const choose = async (text: string) => {
		render(<AdSpendImport />);
		await userEvent.click(
			screen.getByRole("button", { name: "Import ad spend" }),
		);
		await userEvent.upload(
			screen.getByLabelText("Meta Ads Manager export"),
			new File([text], "ads.csv", { type: "text/csv" }),
		);
	};

	it("saves only the campaigns left ticked, for the file's whole range", async () => {
		await choose(FILE);
		expect(
			await screen.findByRole("button", { name: "Import $18.35" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(/replaces all spend saved for Dec 21, 2026 to Dec 23/),
		).toBeInTheDocument();
		await userEvent.click(
			screen.getByRole("checkbox", { name: /Other business/ }),
		);
		await userEvent.click(screen.getByRole("button", { name: "Import $8.35" }));
		await waitFor(() =>
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
		);
		expect(rpc).toHaveBeenCalledTimes(1);
		const [name, args] = rpc.mock.calls[0] ?? [];
		expect(name).toBe("import_ad_spend");
		expect(args).toMatchObject({ p_from: "2026-12-21", p_to: "2026-12-23" });
		expect(args.p_rows).toHaveLength(3);
		expect(args.p_rows[0]).toEqual({
			day: "2026-12-23",
			campaign: "Launch",
			ad_set: "US 25+",
			ad: "Video, v1",
			amount: 3.6,
		});
	});

	it("shows why a file was refused and saves nothing", async () => {
		await choose(FILE.replace('"Campaign name",', '"X",'));
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"missing: Campaign name",
		);
		await userEvent.click(screen.getByRole("button", { name: "Import" }));
		expect(rpc).not.toHaveBeenCalled();
	});

	it("stays open when saving fails", async () => {
		const consoleError = expectConsole("error");
		rpc.mockResolvedValue({
			data: null,
			error: { message: "no", code: "42501", details: "", hint: "" },
		});
		await choose(FILE);
		await userEvent.click(
			await screen.findByRole("button", { name: "Import $18.35" }),
		);
		await waitFor(() => expect(toast.error).toHaveBeenCalled());
		expect(consoleError).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("dialog")).toBeInTheDocument();
	});
});
