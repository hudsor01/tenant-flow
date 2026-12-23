/**
 * @vitest-environment jsdom
 * The admin's sign-ups page (phase 66.8, CAMP-01) over the real query factory
 * and mapper: only the RPC is stubbed.
 */

import { QueryClient } from "@tanstack/react-query";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ADMIN_LEADS_PAGE_SIZE,
	adminLeadQueries,
} from "#hooks/api/query-keys/admin-lead-keys";
import { DiagnosticError } from "#lib/diagnostic-error";
import { buildPersistOptions } from "#providers/query-persistence";
import { render } from "#test/utils/test-render";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));

import { AdminLeads } from "../admin-leads";

function lead(overrides: Record<string, unknown> = {}) {
	return {
		user_id: "u1",
		email: "olivia@example.com",
		full_name: "Olivia Owner",
		signed_up_at: "2026-12-21T15:00:00Z",
		email_confirmed_at: "2026-12-21T15:05:00Z",
		subscription_status: "active",
		subscription_plan: "growth",
		trial_ends_at: null,
		first_utm_source: "facebook",
		first_utm_campaign: "launch",
		first_utm_term: "landlords",
		first_utm_content: "video-1",
		first_touch_at: "2026-12-21T14:00:00Z",
		last_utm_source: "facebook",
		last_utm_campaign: "launch",
		last_utm_term: null,
		last_utm_content: null,
		last_touch_at: "2026-12-21T14:00:00Z",
		first_property_at: "2026-12-22T15:00:00Z",
		first_unit_at: "2026-12-22T15:01:00Z",
		first_lease_at: "2026-12-22T15:02:00Z",
		rent_tracking: false,
		payments: [
			{ at: "2027-01-04T15:00:00Z", amount: 49 },
			{ at: "2027-02-04T15:00:00Z", amount: 49 },
		],
		events: [
			{ at: "2026-12-22T14:00:00Z", name: "faq_open", path: "/pricing" },
		],
		...overrides,
	};
}

const NEW_LEAD = lead({
	user_id: "u2",
	email: "sam@example.com",
	full_name: null,
	email_confirmed_at: null,
	subscription_status: "trialing",
	subscription_plan: null,
	trial_ends_at: "2027-01-05T15:00:00Z",
	first_utm_source: null,
	first_utm_campaign: null,
	first_utm_term: null,
	first_utm_content: null,
	first_touch_at: null,
	last_utm_source: null,
	last_utm_campaign: null,
	last_touch_at: null,
	first_lease_at: null,
	payments: [],
	events: [],
});

const CAMPAIGNS = [
	{ name: "", signups: 30 },
	{ name: "launch", signups: 1 },
];

function answer(leads: unknown[], total = leads.length) {
	return { data: { total, campaigns: CAMPAIGNS, leads }, error: null };
}

async function rowOf(email: string) {
	const row = (await screen.findAllByText(email))[0]?.closest("tr");
	if (!row) throw new Error("no row");
	return within(row);
}

beforeEach(() => rpc.mockReset());
afterEach(cleanup);

describe("the sign-ups page", () => {
	it("shows each account's campaign, steps, status and payments", async () => {
		rpc.mockResolvedValue(answer([lead(), NEW_LEAD]));
		render(<AdminLeads />);

		const paid = await rowOf("olivia@example.com");
		expect(paid.getByText("launch")).toBeInTheDocument();
		expect(paid.getByText("landlords")).toBeInTheDocument();
		expect(paid.getByText("Activated")).toBeInTheDocument();
		expect(paid.getByText("Subscribed")).toBeInTheDocument();
		expect(paid.getByText("$98.00")).toBeInTheDocument();
		expect(
			paid.getAllByRole("listitem").map((item) => item.textContent),
		).toEqual([
			"Email confirmed, done",
			"Property, done",
			"Unit, done",
			"Lease, done",
			"Rent tracking, not done",
		]);

		const fresh = await rowOf("sam@example.com");
		expect(fresh.getByText("No campaign")).toBeInTheDocument();
		expect(fresh.getByText("Not activated")).toBeInTheDocument();
		expect(fresh.getByText("On trial")).toBeInTheDocument();
		expect(fresh.getByText(/^Trial ends /)).toBeInTheDocument();
		expect(fresh.getByText("$0.00")).toBeInTheDocument();
	});

	it("filters by campaign, by no campaign, and back, from the first page", async () => {
		rpc.mockResolvedValue(answer([lead()], ADMIN_LEADS_PAGE_SIZE + 1));
		const user = userEvent.setup();
		render(<AdminLeads />);
		const filter = () => screen.findByLabelText("Campaign");
		await filter();
		expect(rpc).toHaveBeenLastCalledWith("get_admin_leads", {
			p_limit: ADMIN_LEADS_PAGE_SIZE,
			p_offset: 0,
		});

		await user.click(screen.getByRole("button", { name: "Next" }));
		expect(rpc).toHaveBeenLastCalledWith("get_admin_leads", {
			p_limit: ADMIN_LEADS_PAGE_SIZE,
			p_offset: ADMIN_LEADS_PAGE_SIZE,
		});
		await user.selectOptions(await filter(), "launch (1)");
		expect(rpc).toHaveBeenLastCalledWith("get_admin_leads", {
			p_campaign: "launch",
			p_limit: ADMIN_LEADS_PAGE_SIZE,
			p_offset: 0,
		});
		await user.selectOptions(await filter(), "No campaign (30)");
		expect(rpc).toHaveBeenLastCalledWith(
			"get_admin_leads",
			expect.objectContaining({ p_campaign: "" }),
		);
		await user.selectOptions(await filter(), "All sign-ups (31)");
		expect(await filter()).toHaveValue("all");
	});

	it("opens an account's timeline, oldest first", async () => {
		rpc.mockResolvedValue(answer([lead()]));
		const user = userEvent.setup();
		render(<AdminLeads />);
		await user.click(
			await screen.findByRole("button", { name: /Olivia Owner/ }),
		);
		const panel = within(
			await screen.findByRole("dialog", { name: "Olivia Owner" }),
		);
		expect(
			panel
				.getAllByRole("listitem")
				.map((item) => item.firstElementChild?.textContent),
		).toEqual([
			"First arrived from a tagged link",
			"Signed up",
			"Confirmed their email",
			"Opened a question",
			"Added their first property",
			"Added their first unit",
			"Added their first lease",
			"Paid $49.00",
			"Paid $49.00",
		]);
		expect(
			panel.getByText(
				"Campaign: launch, Ad set: landlords, Ad: video-1, Source: facebook",
			),
		).toBeInTheDocument();
	});

	it("shows fixed copy when the read is refused", async () => {
		rpc.mockResolvedValue({
			data: null,
			error: {
				code: "42501",
				message: "unauthorized",
				details: "",
				hint: "",
			},
		});
		render(<AdminLeads />);
		expect(
			await screen.findByText("Couldn't load sign-ups."),
		).toBeInTheDocument();
		expect(screen.queryByText(/unauthorized/)).toBeNull();
	});

	it("says so when nobody has signed up", async () => {
		rpc.mockResolvedValue({
			data: { total: 0, campaigns: [], leads: [] },
			error: null,
		});
		render(<AdminLeads />);
		expect(await screen.findByText("No sign-ups yet")).toBeInTheDocument();
	});
});

describe("the sign-ups read", () => {
	it("fails on the wrong shape instead of rendering it", async () => {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		for (const bad of [
			null,
			[],
			{ total: "1", campaigns: [], leads: [] },
			{ total: 1, campaigns: [], leads: [lead({ email: null })] },
			{ total: 1, campaigns: [], leads: [lead({ payments: null })] },
		]) {
			rpc.mockResolvedValue({ data: bad, error: null });
			await expect(
				client.query(adminLeadQueries.page(null, 0)),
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
		expect(saved(adminLeadQueries.page(null, 0).queryKey)).toBe(false);
		expect(saved(["properties"])).toBe(true);
	});
});
