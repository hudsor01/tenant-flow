/**
 * @vitest-environment jsdom
 * The admin's feedback list (pre-campaign fix list P0-5), with the real
 * query factory and mapper under it: only the session and `fetch` (the
 * PostgREST call to `get_admin_owner_feedback`) are stubbed.
 *
 * Load-bearing: rows render from the mapper (the account, the plan, the
 * rating, the first campaign touch and the three answers in full); an
 * account with no campaign reads "No campaign"; no rows at all is the Empty
 * state; the page count and the Next button come from `total_count`; a
 * failed read shows fixed copy, never the server's text; and a row of the
 * wrong shape fails at the mapper.
 */

import { QueryClient } from "@tanstack/react-query";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	adminFeedbackKeys,
	adminFeedbackQueries,
	OWNER_FEEDBACK_PAGE_SIZE,
} from "#hooks/api/query-keys/feedback-keys";
import { DiagnosticError } from "#lib/diagnostic-error";
import { render } from "#test/utils/test-render";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { getSession: mocks.getSession } }),
}));

import { OwnerFeedbackList } from "../owner-feedback-list";

type RpcRow = Record<string, unknown>;

/** A `get_admin_owner_feedback` row as PostgREST returns it. */
function rpcRow(overrides: RpcRow = {}): RpcRow {
	return {
		id: "5e6f7081-0000-4000-8000-000000000001",
		owner_user_id: "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a",
		liked: "The rent roll.",
		disliked: "Importing tenants took two tries.",
		wanted: "A way to attach receipts.\nAnd bulk edits.",
		rating: 4,
		created_at: "2026-12-20T15:04:05.000Z",
		owner_email: "olivia.owner@example.com",
		owner_full_name: "Olivia Owner",
		subscription_status: "trialing",
		subscription_plan: "growth",
		trial_ends_at: "2026-12-28T15:04:05.000Z",
		signed_up_at: "2026-12-14T15:04:05.000Z",
		first_utm_campaign: "launch-dec",
		first_utm_term: "landlords-25-54",
		first_utm_content: "video-1",
		first_utm_source: "facebook",
		total_count: 1,
		...overrides,
	};
}

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

const originalFetch = globalThis.fetch;
const fetchMock = vi.fn<typeof fetch>();

/** The body of the nth PostgREST call. */
function requestBody(call: number): unknown {
	const init = fetchMock.mock.calls[call]?.[1];
	return JSON.parse(String(init?.body));
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://test-supabase");
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
	mocks.getSession.mockResolvedValue({
		data: { session: { access_token: "admin-token" } },
	});
	globalThis.fetch = fetchMock;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = originalFetch;
	vi.unstubAllEnvs();
});

/** The first page, read through the real queryFn and mapper. */
function readFirstPage() {
	return new QueryClient({
		defaultOptions: { queries: { retry: false } },
	}).query(adminFeedbackQueries.page(0));
}

describe("the admin feedback read maps each row", () => {
	it("maps every column, and takes the total from total_count", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(200, [rpcRow({ total_count: 37 })]),
		);

		await expect(readFirstPage()).resolves.toEqual({
			rows: [
				{
					id: "5e6f7081-0000-4000-8000-000000000001",
					ownerUserId: "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a",
					liked: "The rent roll.",
					disliked: "Importing tenants took two tries.",
					wanted: "A way to attach receipts.\nAnd bulk edits.",
					rating: 4,
					createdAt: "2026-12-20T15:04:05.000Z",
					ownerEmail: "olivia.owner@example.com",
					ownerFullName: "Olivia Owner",
					subscriptionStatus: "trialing",
					subscriptionPlan: "growth",
					trialEndsAt: "2026-12-28T15:04:05.000Z",
					signedUpAt: "2026-12-14T15:04:05.000Z",
					firstUtmCampaign: "launch-dec",
					firstUtmTerm: "landlords-25-54",
					firstUtmContent: "video-1",
					firstUtmSource: "facebook",
				},
			],
			total: 37,
		});
	});

	it("reads the nullable columns as null, and no rows as a total of 0", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(200, [
				rpcRow({
					liked: null,
					disliked: null,
					wanted: null,
					rating: null,
					owner_full_name: null,
					subscription_status: null,
					subscription_plan: null,
					trial_ends_at: null,
					signed_up_at: null,
					first_utm_campaign: null,
					first_utm_term: null,
					first_utm_content: null,
					first_utm_source: null,
				}),
			]),
		);
		const { rows } = await readFirstPage();
		expect(rows[0]).toMatchObject({
			liked: null,
			rating: null,
			ownerFullName: null,
			subscriptionPlan: null,
			trialEndsAt: null,
			firstUtmCampaign: null,
			firstUtmSource: null,
		});

		fetchMock.mockResolvedValue(jsonResponse(200, []));
		await expect(readFirstPage()).resolves.toEqual({ rows: [], total: 0 });
	});

	it("fails on a row or a body of the wrong shape instead of rendering it", async () => {
		for (const bad of [
			[null],
			[[]],
			["row"],
			[rpcRow({ id: null })],
			[rpcRow({ owner_email: null })],
			[rpcRow({ created_at: 20261220 })],
			[rpcRow({ rating: "4" })],
			[rpcRow({ liked: 7 })],
			[rpcRow({ total_count: "37" })],
			[rpcRow({ total_count: undefined })],
			// Not an array at all.
			rpcRow(),
			null,
		]) {
			fetchMock.mockResolvedValue(jsonResponse(200, bad));
			await expect(readFirstPage()).rejects.toBeInstanceOf(DiagnosticError);
		}
	});
});

describe("the admin feedback list", () => {
	it("asks PostgREST for the first page as the signed-in admin", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, [rpcRow()]));
		render(<OwnerFeedbackList />);

		await screen.findByText("olivia.owner@example.com");
		expect(fetchMock).toHaveBeenCalledOnce();
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe(
			"http://test-supabase/rest/v1/rpc/get_admin_owner_feedback",
		);
		expect(init.method).toBe("POST");
		expect(init.headers).toEqual({
			"Content-Type": "application/json",
			apikey: "sb_publishable_test",
			Authorization: "Bearer admin-token",
		});
		expect(requestBody(0)).toEqual({
			p_limit: OWNER_FEEDBACK_PAGE_SIZE,
			p_offset: 0,
		});
		expect(OWNER_FEEDBACK_PAGE_SIZE).toBeLessThanOrEqual(200);
		expect(adminFeedbackKeys.page(0)).toEqual(["admin-feedback", "list", 0]);
	});

	it("renders a row from the mapper: account, plan, rating, campaign and the three answers in full", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, [rpcRow()]));
		render(<OwnerFeedbackList />);

		const email = await screen.findByText("olivia.owner@example.com");
		const row = email.closest("tr");
		if (!row) throw new Error("no row");
		const cells = within(row);

		expect(
			screen.getAllByRole("columnheader").map((th) => th.textContent),
		).toEqual([
			"Date",
			"Owner",
			"Plan",
			"Rating",
			"Campaign (first touch)",
			"Answers",
		]);
		expect(row.querySelector("time")).toHaveAttribute(
			"datetime",
			"2026-12-20T15:04:05.000Z",
		);
		expect(cells.getByText("Olivia Owner")).toBeInTheDocument();
		expect(cells.getByText(/^Signed up /)).toBeInTheDocument();
		expect(cells.getByText("growth")).toBeInTheDocument();
		expect(cells.getByText("trialing")).toBeInTheDocument();
		expect(cells.getByText(/^Trial ends /)).toBeInTheDocument();
		expect(cells.getByText("4 of 5")).toBeInTheDocument();

		// Campaign, ad set and ad, as the campaign's links tag them.
		const terms = [...row.querySelectorAll("dt")].map((dt) => [
			dt.textContent,
			dt.nextElementSibling?.textContent,
		]);
		expect(terms).toEqual([
			["Campaign:", "launch-dec"],
			["Ad set:", "landlords-25-54"],
			["Ad:", "video-1"],
			["Source:", "facebook"],
			["What do you like?", "The rent roll."],
			["What don't you like?", "Importing tenants took two tries."],
			[
				"What would you change or add?",
				"A way to attach receipts.\nAnd bulk edits.",
			],
		]);
		// Full text, wrapped: line breaks kept, nothing truncated.
		const wanted = cells.getByText(/A way to attach receipts\./);
		expect(wanted).toHaveClass("whitespace-pre-wrap", "wrap-break-word");
		expect(wanted.className).not.toMatch(/truncate|line-clamp/);
		const count = screen.getByRole("status");
		expect(count).toHaveTextContent("1 response, newest first");
		// space-y-* spaces children with a zero-specificity `:where()` margin:
		// a margin utility on the count line (mb-0) would win and put it flush
		// against the table. jsdom has no layout, so the classes are the pin.
		expect(count.parentElement).toHaveClass("space-y-4");
		expect(count.nextElementSibling).not.toBeNull();
		expect(count.className).not.toMatch(/(?:^|\s)-?m[bye]?-/);
		expect(cells.queryByText("No campaign")).not.toBeInTheDocument();
	});

	it('says "No campaign" for an account with no campaign record, and "No answer" / "No rating" for what was left out', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(200, [
				rpcRow({
					liked: null,
					wanted: null,
					rating: null,
					owner_full_name: null,
					subscription_plan: null,
					subscription_status: "active",
					trial_ends_at: null,
					first_utm_campaign: null,
					first_utm_term: null,
					first_utm_content: null,
					first_utm_source: null,
				}),
			]),
		);
		render(<OwnerFeedbackList />);

		const email = await screen.findByText("olivia.owner@example.com");
		const row = email.closest("tr");
		if (!row) throw new Error("no row");
		const cells = within(row);
		expect(cells.getByText("No campaign")).toBeInTheDocument();
		expect(cells.queryByText("Campaign:")).not.toBeInTheDocument();
		expect(cells.getByText("No rating")).toBeInTheDocument();
		expect(cells.getAllByText("No answer")).toHaveLength(2);
		expect(cells.getByText("No name")).toBeInTheDocument();
		expect(cells.getByText("No plan")).toBeInTheDocument();
		expect(cells.queryByText(/^Trial ends /)).not.toBeInTheDocument();
	});

	it("shows the campaign parts that were saved, when only some were", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(200, [
				rpcRow({ first_utm_term: null, first_utm_content: "" }),
			]),
		);
		render(<OwnerFeedbackList />);

		const email = await screen.findByText("olivia.owner@example.com");
		const row = email.closest("tr");
		if (!row) throw new Error("no row");
		expect(
			[...row.querySelectorAll("dt")].slice(0, 2).map((dt) => dt.textContent),
		).toEqual(["Campaign:", "Source:"]);
	});

	it("shows the empty state when there is no feedback", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, []));
		render(<OwnerFeedbackList />);

		expect(await screen.findByText("No feedback yet")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Answers appear here when an owner sends the feedback form.",
			),
		).toBeInTheDocument();
		expect(screen.queryByRole("table")).not.toBeInTheDocument();
		expect(
			screen.queryByRole("navigation", { name: "Feedback pages" }),
		).not.toBeInTheDocument();
	});

	it("shows no pager when everything fits on one page", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(200, [rpcRow({ total_count: OWNER_FEEDBACK_PAGE_SIZE })]),
		);
		render(<OwnerFeedbackList />);

		await screen.findByText("olivia.owner@example.com");
		expect(
			screen.queryByRole("navigation", { name: "Feedback pages" }),
		).not.toBeInTheDocument();
	});

	it("pages by total_count: the count, the page total, and Next until the last page", async () => {
		const total = OWNER_FEEDBACK_PAGE_SIZE * 2 + 1;
		fetchMock.mockImplementation(async (_url, init) => {
			const body: unknown = JSON.parse(String(init?.body));
			const offset =
				typeof body === "object" && body !== null && "p_offset" in body
					? Number(body.p_offset)
					: 0;
			return jsonResponse(200, [
				rpcRow({
					id: `5e6f7081-0000-4000-8000-00000000000${offset / OWNER_FEEDBACK_PAGE_SIZE}`,
					owner_email: `owner-${offset}@example.com`,
					total_count: total,
				}),
			]);
		});
		const user = userEvent.setup();
		render(<OwnerFeedbackList />);

		await screen.findByText("owner-0@example.com");
		const pager = () =>
			within(screen.getByRole("navigation", { name: "Feedback pages" }));
		expect(screen.getByRole("status")).toHaveTextContent(
			`${total} responses, newest first`,
		);
		expect(pager().getByText("Page 1 of 3")).toBeInTheDocument();
		expect(pager().getByRole("button", { name: "Previous" })).toBeDisabled();
		expect(pager().getByRole("button", { name: "Next" })).toBeEnabled();

		await user.click(pager().getByRole("button", { name: "Next" }));
		await screen.findByText(`owner-${OWNER_FEEDBACK_PAGE_SIZE}@example.com`);
		expect(requestBody(1)).toEqual({
			p_limit: OWNER_FEEDBACK_PAGE_SIZE,
			p_offset: OWNER_FEEDBACK_PAGE_SIZE,
		});
		expect(pager().getByText("Page 2 of 3")).toBeInTheDocument();
		expect(pager().getByRole("button", { name: "Previous" })).toBeEnabled();

		await user.click(pager().getByRole("button", { name: "Next" }));
		await screen.findByText(
			`owner-${OWNER_FEEDBACK_PAGE_SIZE * 2}@example.com`,
		);
		expect(pager().getByText("Page 3 of 3")).toBeInTheDocument();
		await waitFor(() =>
			expect(pager().getByRole("button", { name: "Next" })).toBeDisabled(),
		);

		await user.click(pager().getByRole("button", { name: "Previous" }));
		await screen.findByText(`owner-${OWNER_FEEDBACK_PAGE_SIZE}@example.com`);
		expect(pager().getByText("Page 2 of 3")).toBeInTheDocument();
	});

	it("shows fixed copy and a retry when the read is refused, never the server's text", async () => {
		fetchMock.mockResolvedValueOnce(
			jsonResponse(403, { code: "42501", message: "unauthorized" }),
		);
		const user = userEvent.setup();
		render(<OwnerFeedbackList />);

		expect(
			await screen.findByText("Couldn't load feedback."),
		).toBeInTheDocument();
		expect(screen.queryByText(/unauthorized|42501|PostgREST/)).toBeNull();
		expect(screen.queryByRole("table")).not.toBeInTheDocument();

		fetchMock.mockResolvedValue(jsonResponse(200, [rpcRow()]));
		await user.click(screen.getByRole("button", { name: "Try again" }));
		expect(
			await screen.findByText("olivia.owner@example.com"),
		).toBeInTheDocument();
	});

	it("does not call PostgREST without a session", async () => {
		mocks.getSession.mockResolvedValue({ data: { session: null } });
		render(<OwnerFeedbackList />);

		expect(
			await screen.findByText("Couldn't load feedback."),
		).toBeInTheDocument();
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
