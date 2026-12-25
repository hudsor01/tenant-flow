/**
 * The deposit letter (66.6 DEP-03): what it lists, that the PDF and the
 * preview agree, and what Save and Download do, over a faked Supabase client.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	buildDepositLetterHtml,
	type DepositLetterData,
} from "#lib/notices/deposit-letter-html";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { render } from "#test/utils/test-render";

const { fromMock, pdfMock, uploadMock, downloadMock, toastMock } = vi.hoisted(
	() => ({
		fromMock: vi.fn(),
		pdfMock: vi.fn(),
		uploadMock: vi.fn(),
		downloadMock: vi.fn(),
		toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
	}),
);
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: fromMock }),
}));
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("#hooks/api/use-profile", () => ({
	useProfile: () => ({
		data: { full_name: "Pat Owner", email: "owner@example.com" },
		isError: false,
	}),
}));
vi.mock("#hooks/api/use-report-mutations", () => ({
	fetchPdfFromHtml: pdfMock,
}));
vi.mock("#lib/reports/download-blob", () => ({ downloadBlob: downloadMock }));
vi.mock("#hooks/api/query-keys/document-keys", async (original) => {
	const actual =
		await original<typeof import("#hooks/api/query-keys/document-keys")>();
	return {
		...actual,
		documentMutations: {
			...actual.documentMutations,
			upload: () => ({ mutationFn: uploadMock }),
		},
	};
});

import { buildDepositLetterData } from "../deposit-letter-data";
import { DepositLetterDialog } from "../deposit-letter-dialog";

const LEASE_ID = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";
const entry = (id: string, kind: string, amount: number, extra = {}) => ({
	id,
	kind,
	amount,
	entry_date: "2026-12-10",
	held_where: null,
	reason: null,
	description: null,
	reverses_id: null,
	inspection_rooms: null,
	expenses: null,
	...extra,
});
const ENTRIES = [
	entry("received", "received", 1500),
	entry("cleaning", "deduction", -120.1, {
		reason: "cleaning",
		description: "Oven <b>grease</b>",
		inspection_rooms: { room_name: "Kitchen" },
	}),
	entry("mistake", "deduction", -300, {
		reason: "damage",
		description: "Wrong lease",
	}),
	entry("undo", "deduction", 300, {
		reason: "damage",
		description: "Wrong lease",
		reverses_id: "mistake",
	}),
	entry("refund", "returned", -1000.2),
];
const LEASE = {
	id: LEASE_ID,
	tenants: { first_name: "Jordan", last_name: "Tenant", name: null },
	units: {
		unit_number: "4B",
		property_id: "p",
		properties: {
			name: "Main",
			address_line1: "12 Main St",
			city: "Austin",
			state: "TX",
		},
	},
	deposit_settlements: { moved_out_on: "2026-12-01" },
};

function show(entries: unknown[] = ENTRIES) {
	fromMock.mockImplementation((table: string) =>
		createQueryChain({ data: table === "deposit_entries" ? entries : LEASE }),
	);
	const onOpenChange = vi.fn();
	render(
		<DepositLetterDialog leaseId={LEASE_ID} open onOpenChange={onOpenChange} />,
	);
	return onOpenChange;
}

/** The PDF table's rows as text, from the HTML sent to be rendered. */
function sentRows(): string[][] {
	const html = String(pdfMock.mock.calls[0]?.[0]);
	const page = new DOMParser().parseFromString(html, "text/html");
	return [...page.querySelectorAll("tbody tr")].map((row) =>
		[...row.querySelectorAll("td")].map((cell) => cell.textContent ?? ""),
	);
}

describe("DepositLetterDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		pdfMock.mockResolvedValue(new Blob(["pdf"]));
		uploadMock.mockResolvedValue({ id: "doc" });
	});

	it("lists every entry but a reversed pair, adds up, and saves it to the lease", async () => {
		const user = userEvent.setup();
		const onOpenChange = show();
		await screen.findByText("Cleaning: Oven <b>grease</b> (Kitchen)");
		expect(screen.queryByText(/Wrong lease/)).toBeNull();
		await user.type(screen.getByLabelText("Note (optional)"), "Sent by check.");
		await user.click(screen.getByRole("button", { name: "Save to Documents" }));
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

		const rows = sentRows();
		expect(rows).toEqual([
			["Security deposit received", "", "$1,500.00"],
			[
				"Cleaning: Oven <b>grease</b> (Kitchen)",
				"December 10, 2026",
				"-$120.10",
			],
			["Total deductions", "", "-$120.10"],
			["Returned to you", "December 10, 2026", "$1,000.20"],
			["Balance not yet returned", "", "$379.70"],
		]);
		// The preview shows the same lines and amounts.
		const preview = within(screen.getByRole("table"))
			.getAllByRole("row")
			.slice(1)
			.map((row) => row.lastElementChild?.textContent);
		expect(preview).toEqual(rows.map((row) => row[2]));

		const html = String(pdfMock.mock.calls[0]?.[0]);
		expect(html).toContain("12 Main St, Unit 4B, Austin, TX");
		expect(html).toContain("December 1, 2026");
		expect(html).toContain("Sent by check.");
		// A late letter must not tell the tenant so.
		expect(html).not.toMatch(/deadline|Tex\. Prop/);
		expect(uploadMock.mock.calls[0]?.[0]).toMatchObject({
			entityType: "lease",
			entityId: LEASE_ID,
			mimeType: "application/pdf",
			category: "other",
		});
		expect(toastMock.success).toHaveBeenCalledWith("Letter saved to Documents");
	});

	it("says when part of the deposit is neither kept nor returned", async () => {
		show();
		expect(
			await screen.findByText(/\$379\.70 is neither kept nor returned/),
		).toBeInTheDocument();
	});

	it("downloads without saving", async () => {
		const user = userEvent.setup();
		const onOpenChange = show();
		await screen.findByRole("table");
		await user.click(screen.getByRole("button", { name: "Download PDF" }));
		await waitFor(() => expect(downloadMock).toHaveBeenCalledTimes(1));
		expect(uploadMock).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("saves nothing and stays open when the PDF fails", async () => {
		const user = userEvent.setup();
		pdfMock.mockRejectedValue(new Error("boom"));
		const onOpenChange = show();
		await screen.findByRole("table");
		await user.click(screen.getByRole("button", { name: "Save to Documents" }));
		await waitFor(() =>
			expect(toastMock.error).toHaveBeenCalledWith(
				"Couldn't create the letter",
				expect.anything(),
			),
		);
		expect(uploadMock).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});
});

describe("the letter's words", () => {
	const data = (extra: Partial<DepositLetterData> = {}): DepositLetterData => ({
		...buildDepositLetterData({
			lease: { tenant: null, unit: null },
			entries: [],
			movedOutOn: null,
			profile: { full_name: " ", email: "owner@example.com" },
			today: "2026-12-25",
			note: "",
		}),
		...extra,
	});

	it("escapes what the owner and tenant records hold", () => {
		const html = buildDepositLetterHtml(
			data({
				tenantName: "<img src=x>",
				propertyAddress: "<i>1</i>",
				note: "<script>1</script>\nline",
			}),
		);
		const page = new DOMParser().parseFromString(html, "text/html");
		expect(page.querySelectorAll("img, i, script")).toHaveLength(0);
		expect(page.body.textContent).toContain("To: <img src=x>");
		expect(page.body.textContent).toContain("Property: <i>1</i>");
		expect(html).toContain("&lt;script&gt;1&lt;/script&gt;<br>line");
	});

	it("signs with the email when no name is set, and claims nothing legal", () => {
		const html = buildDepositLetterHtml(data());
		expect(html).toContain("Sincerely,<br>owner@example.com");
		expect(html).not.toContain("return deadline");
		expect(html).toContain("Total returned to you");
		expect(html).toContain("It is not legal advice.");
		expect(html).not.toMatch(/tenantflow|compl(y|ies|iant)/i);
	});
});
