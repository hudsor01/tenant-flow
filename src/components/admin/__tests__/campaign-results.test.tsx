/**
 * @vitest-environment jsdom
 * The admin's campaign results (phase 66.8, CAMP-02, CAMP-03) over the real query
 * factory and mapper: only the RPC is stubbed.
 */

import { QueryClient } from "@tanstack/react-query";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminCampaignQueries } from "#hooks/api/query-keys/admin-campaign-keys";
import { DiagnosticError } from "#lib/diagnostic-error";
import { buildPersistOptions } from "#providers/query-persistence";
import { render } from "#test/utils/test-render";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));

import { CampaignResults } from "../campaign-results";

const row = (
	campaign: string | null,
	ad_set: string | null,
	ad: string | null,
	counts: Record<string, unknown> = {},
) => ({
	campaign,
	ad_set,
	ad,
	visits: 0,
	signups: 0,
	confirmed: 0,
	activated: 0,
	paid: 0,
	revenue: 0,
	spend: 0,
	...counts,
});

const week = (start: string, counts: Record<string, unknown> = {}) => ({
	week: start,
	signups: 0,
	confirmed: 0,
	activated: 0,
	trial_over: 0,
	paid: 0,
	revenue: 0,
	...counts,
});

const BODY = {
	row_count: 6,
	spend_through: null,
	rows: [
		row(null, null, null, { visits: 1200, signups: 49 }),
		row("launch", null, null, {
			visits: 1200,
			signups: 40,
			confirmed: 30,
			activated: 10,
			paid: 2,
			revenue: 98,
		}),
		row("launch", "landlords", null, { signups: 19, confirmed: 18 }),
		row("launch", "landlords", "", { signups: 20, confirmed: 5 }),
		row("", null, null, { signups: 9 }),
	],
	cohorts: [
		week("2026-12-21", {
			signups: 40,
			confirmed: 20,
			trial_over: 19,
			paid: 7,
		}),
		week("2026-12-14", {
			signups: 40,
			trial_over: 20,
			paid: 5,
			revenue: 245,
		}),
	],
};

const cells = async (name: RegExp) =>
	within(await screen.findByRole("row", { name }))
		.getAllByRole("cell")
		.map((cell) => cell.textContent);

beforeEach(() => {
	rpc.mockReset();
	rpc.mockResolvedValue({ data: BODY, error: null });
});
afterEach(cleanup);
// Where visits stop has its own query and its own test.
vi.mock("../campaign-steps", () => ({ CampaignSteps: () => null }));

describe("the campaign results page", () => {
	it("shows each level, with a rate only from 20 people up", async () => {
		render(<CampaignResults />);
		expect(await cells(/^Campaign:\s*launch/)).toEqual([
			"Campaign: launch",
			"1,200",
			"40",
			"30 (75%)",
			"10 (25%)",
			"2 (5%)",
			"$98.00",
		]);
		expect((await cells(/^Ad set:\s*landlords/))[3]).toBe("18");
		expect((await cells(/^Ad:\s*not named/))[3]).toBe("5 (25%)");
		expect((await cells(/^No campaign/))[2]).toBe("9");
		expect((await cells(/^Everything/))[2]).toBe("49");
	});

	it("measures paid against trials that are over", async () => {
		render(<CampaignResults />);
		expect((await cells(/^Dec 14, 2026/)).slice(4)).toEqual([
			"20",
			"5 (25%)",
			"$245.00",
		]);
		expect((await cells(/^Dec 21, 2026/)).slice(4, 6)).toEqual(["19", "7"]);
	});

	it("prices each result, and says so when there is none", async () => {
		rpc.mockResolvedValue({
			data: {
				...BODY,
				spend_through: "2026-12-23",
				rows: [
					row(null, null, null, { signups: 9, spend: 100 }),
					row("launch", null, null, {
						signups: 8,
						activated: 3,
						spend: 100,
					}),
					row("free", null, null, { signups: 5 }),
				],
			},
			error: null,
		});
		render(<CampaignResults />);
		const cost = within(await screen.findByRole("region", { name: "Cost" }));
		expect(cost.getByText(/through Dec 23, 2026/)).toBeInTheDocument();
		// One header row and one campaign: no total, and none that cost nothing.
		const rows = cost.getAllByRole("row");
		expect(rows).toHaveLength(2);
		expect(
			within(rows[1] as HTMLElement)
				.getAllByRole("cell")
				.map((cell) => cell.textContent),
		).toEqual(["Campaign: launch", "$100.00", "$12.50", "$33.33", "None yet"]);
	});

	it("asks for spend until some is imported", async () => {
		render(<CampaignResults />);
		const cost = within(await screen.findByRole("region", { name: "Cost" }));
		expect(cost.getByText(/Import ad spend to see/)).toBeInTheDocument();
		expect(cost.queryByRole("table")).not.toBeInTheDocument();
	});

	it("says when rows were left out, and only then", async () => {
		render(<CampaignResults />);
		expect(
			await screen.findByText(/Showing the first 5 of 6 rows/),
		).toBeInTheDocument();
		cleanup();
		rpc.mockResolvedValue({ data: { ...BODY, row_count: 5 }, error: null });
		render(<CampaignResults />);
		await cells(/^Everything/);
		expect(screen.queryByText(/Showing the first/)).not.toBeInTheDocument();
	});

	it("asks for the chosen period", async () => {
		render(<CampaignResults />);
		await cells(/^Everything/);
		expect(rpc).toHaveBeenLastCalledWith("get_admin_campaign_results", {
			p_weeks: 12,
		});
		await userEvent.selectOptions(screen.getByLabelText("Period"), "4");
		await waitFor(() =>
			expect(rpc).toHaveBeenLastCalledWith("get_admin_campaign_results", {
				p_weeks: 4,
			}),
		);
	});

	it("offers a retry when loading fails", async () => {
		rpc.mockResolvedValue({
			data: null,
			error: { message: "no", code: "42501", details: "", hint: "" },
		});
		render(<CampaignResults />);
		const retry = await screen.findByRole("button", { name: "Try again" });
		rpc.mockResolvedValue({ data: BODY, error: null });
		await userEvent.click(retry);
		expect((await cells(/^Everything/))[2]).toBe("49");
	});

	it("fails on the wrong shape instead of rendering it", async () => {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		for (const bad of [
			null,
			{ rows: [], cohorts: [] },
			{ ...BODY, rows: [row("a", null, null, { visits: null })] },
			{ ...BODY, rows: [row("a", null, null, { spend: null })] },
			{ ...BODY, cohorts: [week("2026-12-21", { trial_over: "1" })] },
		]) {
			rpc.mockResolvedValue({ data: bad, error: null });
			await expect(
				client.query(adminCampaignQueries.results(12)),
			).rejects.toBeInstanceOf(DiagnosticError);
		}
	});

	it("is never written to the browser's saved cache", () => {
		const { shouldDehydrateQuery } = buildPersistOptions({
			persister: {
				persistClient: vi.fn(),
				restoreClient: vi.fn(),
				removeClient: vi.fn(),
			},
			maxAge: 1,
			buster: "t",
		}).dehydrateOptions;
		const saved = (queryKey: readonly unknown[]) => {
			const client = new QueryClient();
			client.setQueryData(queryKey, { any: "data" });
			const query = client.getQueryCache().find({ queryKey });
			if (!query) throw new Error("no query");
			return shouldDehydrateQuery(query);
		};
		expect(saved(adminCampaignQueries.results(12).queryKey)).toBe(false);
		expect(saved(["properties"])).toBe(true);
	});
});
