/**
 * @vitest-environment jsdom
 * Where campaign visits stop (phase 66.8, CAMP-05, CAMP-06) over the real
 * query factory and mapper: only the RPC is stubbed.
 */

import { QueryClient } from "@tanstack/react-query";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminCampaignQueries } from "#hooks/api/query-keys/admin-campaign-keys";
import { DiagnosticError } from "#lib/diagnostic-error";
import { render } from "#test/utils/test-render";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));

import { CampaignSteps } from "../campaign-steps";

const step = (campaign: string | null, counts: Record<string, unknown>) => ({
	campaign,
	visits: 0,
	opened: 0,
	email: 0,
	password: 0,
	sent: 0,
	completed: 0,
	...counts,
});

const landing = (counts: Record<string, unknown> = {}) => ({
	campaign: "launch",
	path: "/pricing",
	visits: 1,
	moved_on: 0,
	seconds: 9,
	scrolled: 60,
	...counts,
});

const BODY = {
	steps: [
		step("launch", { visits: 40, opened: 10, email: 4, password: 3, sent: 2 }),
		step("small", { visits: 19, opened: 10 }),
		step("", { visits: 5 }),
		step(null, { opened: 7, completed: 1 }),
	],
	stops: [
		{ kind: "refused", reason: "Password length", visits: 2 },
		{ kind: "failed", reason: "weak_password", visits: 1 },
	],
	landings: [
		landing({ visits: 20, moved_on: 5, seconds: 75 }),
		landing({ path: "", seconds: null, scrolled: null }),
	],
};
const EMPTY = { steps: [], stops: [], landings: [] };

const cells = async (name: RegExp) =>
	within(await screen.findByRole("row", { name }))
		.getAllByRole("cell")
		.map((cell) => cell.textContent);

beforeEach(() => {
	rpc.mockReset();
	rpc.mockResolvedValue({ data: BODY, error: null });
});
afterEach(cleanup);

describe("where visitors stop", () => {
	it("shows how far each campaign's visits got, with a rate from 20 up", async () => {
		render(<CampaignSteps weeks={4} />);
		expect(await cells(/^Campaign:\s*launch 40/)).toEqual([
			"Campaign: launch",
			"40",
			"10 (25%)",
			"4 (10%)",
			"3 (8%)",
			"2 (5%)",
			"0 (0%)",
		]);
		expect((await cells(/^Campaign:\s*small/)).slice(1, 3)).toEqual([
			"19",
			"10",
		]);
		expect((await cells(/^Link without a campaign name/))[1]).toBe("5");
		expect(rpc).toHaveBeenCalledWith("get_admin_campaign_steps", {
			p_weeks: 4,
		});
	});

	it("does not state a visit total for visits no link brought", async () => {
		render(<CampaignSteps weeks={4} />);
		expect(await cells(/^Other visits/)).toEqual([
			"Other visits",
			"Not counted",
			"7",
			"0",
			"0",
			"0",
			"1",
		]);
	});

	it("says what stopped them in words", async () => {
		render(<CampaignSteps weeks={4} />);
		const items = (await screen.findAllByRole("listitem")).map(
			(item) => item.textContent,
		);
		expect(items).toEqual([
			"Password under 12 characters: 2 visits",
			"Sign-up failed after sending: weak_password: 1 visit",
		]);
	});

	it("shows how each landing page was left", async () => {
		render(<CampaignSteps weeks={4} />);
		expect(await cells(/\/pricing/)).toEqual([
			"Campaign: launch/pricing",
			"20",
			"5 (25%)",
			"1 min 15 sec",
			"60%",
		]);
		expect((await cells(/Page not recorded/)).slice(3)).toEqual([
			"Unknown",
			"Unknown",
		]);
	});

	it("says when there is nothing yet", async () => {
		rpc.mockResolvedValue({ data: EMPTY, error: null });
		render(<CampaignSteps weeks={4} />);
		expect(
			await screen.findByText("No visits in this period."),
		).toBeInTheDocument();
		expect(
			screen.getByText("Nothing recorded in this period."),
		).toBeInTheDocument();
		expect(screen.queryByRole("table")).not.toBeInTheDocument();
		expect(screen.queryByText(/What stopped/)).not.toBeInTheDocument();
	});

	it("offers a retry when loading fails", async () => {
		rpc.mockResolvedValue({
			data: null,
			error: { message: "no", code: "42501", details: "", hint: "" },
		});
		render(<CampaignSteps weeks={4} />);
		const retry = await screen.findByRole("button", { name: "Try again" });
		rpc.mockResolvedValue({ data: BODY, error: null });
		await userEvent.click(retry);
		expect((await cells(/^Campaign:\s*launch 40/))[1]).toBe("40");
	});

	it("fails on the wrong shape instead of rendering it", async () => {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		for (const bad of [
			null,
			{},
			{ ...EMPTY, steps: [step("a", { sent: null })] },
			{ ...EMPTY, stops: [{ kind: "refused", reason: null, visits: 1 }] },
			{ ...EMPTY, landings: [landing({ seconds: "9" })] },
		]) {
			rpc.mockResolvedValue({ data: bad, error: null });
			await expect(
				client.query(adminCampaignQueries.steps(4)),
			).rejects.toBeInstanceOf(DiagnosticError);
		}
	});
});
