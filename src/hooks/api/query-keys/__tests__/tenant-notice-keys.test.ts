/**
 * The tenant-notice data layer (66.5-21, ROLL-03): the key factory, the
 * latest-sent leaf the late-notice dialog reads, and the send-tenant-notice
 * call with its refusal mapping (66.5-12's response contract).
 *
 * Load-bearing: the posted body is the input as given (the notice's
 * rentIsLate included, which names the email), a 402 becomes a PaywallError
 * (feature tenant_notice) carrying the gate's reason, each fixed refusal code
 * keeps its code, an unknown code maps to null, 409 carries the `emailedAt`
 * the resend confirm names, and no error's message is the server's text.
 */

import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagnosticError } from "#lib/diagnostic-error";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const mocks = vi.hoisted(() => ({
	getSession: vi.fn(),
	from: vi.fn(),
	handlePostgrestError: vi.fn((error: { message: string }) => {
		throw new Error(`PostgREST error: ${error.message}`);
	}),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: { getSession: mocks.getSession },
		from: mocks.from,
	}),
}));

vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: mocks.handlePostgrestError,
}));

import { mutationKeys } from "../../mutation-keys";
import { PaywallError } from "../report-keys";
import {
	TenantNoticeError,
	tenantNoticeKeys,
	tenantNoticeMutations,
	tenantNoticeQueries,
} from "../tenant-notice-keys";

const LEASE = "3c4d5e6f-0000-4000-8000-000000000001";
const DOCUMENT = "4d5e6f70-0000-4000-8000-000000000001";
const NOTICE = "5e6f7081-0000-4000-8000-000000000001";
const PERIOD = "2026-12-01";

const PAYLOAD = {
	leaseId: LEASE,
	documentId: DOCUMENT,
	periodMonth: PERIOD,
	totalOwed: 1540,
	rentIsLate: false,
	resend: false,
};

function jsonResponse(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

async function send(): Promise<unknown> {
	const { mutationFn } = tenantNoticeMutations.send();
	if (!mutationFn) throw new Error("no mutationFn");
	return mutationFn(PAYLOAD, { client: new QueryClient(), meta: undefined });
}

async function sendError(): Promise<unknown> {
	return send().then(
		() => {
			throw new Error("expected a rejection");
		},
		(error: unknown) => error,
	);
}

describe("tenantNoticeKeys", () => {
	it("nests latest under the lease under the domain", () => {
		expect(tenantNoticeKeys.all).toEqual(["tenant-notices"]);
		expect(tenantNoticeKeys.forLease(LEASE)).toEqual(["tenant-notices", LEASE]);
		expect(tenantNoticeKeys.latest(LEASE, PERIOD)).toEqual([
			"tenant-notices",
			LEASE,
			"latest",
			PERIOD,
		]);
		expect(tenantNoticeQueries.latest(LEASE, PERIOD).queryKey).toEqual(
			tenantNoticeKeys.latest(LEASE, PERIOD),
		);
	});
});

describe("tenantNoticeQueries.latest", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	function runLatest(): Promise<unknown> {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		return client.query(tenantNoticeQueries.latest(LEASE, PERIOD));
	}

	it("reads the newest sent late_rent row for the lease and month", async () => {
		const chain = createQueryChain({
			data: [
				{
					id: NOTICE,
					email_status: "sent",
					emailed_at: "2026-12-10T15:00:00Z",
					document_id: DOCUMENT,
					created_at: "2026-12-10T14:59:58Z",
				},
			],
		});
		mocks.from.mockReturnValue(chain);

		await expect(runLatest()).resolves.toEqual({
			id: NOTICE,
			emailStatus: "sent",
			emailedAt: "2026-12-10T15:00:00Z",
			documentId: DOCUMENT,
			createdAt: "2026-12-10T14:59:58Z",
		});
		expect(mocks.from).toHaveBeenCalledWith("tenant_notices");
		expect(chain.select).toHaveBeenCalledWith(
			"id, email_status, emailed_at, document_id, created_at",
		);
		expect(chain.eq).toHaveBeenCalledWith("lease_id", LEASE);
		expect(chain.eq).toHaveBeenCalledWith("kind", "late_rent");
		expect(chain.eq).toHaveBeenCalledWith("period_month", PERIOD);
		expect(chain.eq).toHaveBeenCalledWith("email_status", "sent");
		expect(chain.order).toHaveBeenCalledWith("emailed_at", {
			ascending: false,
		});
		expect(chain.limit).toHaveBeenCalledWith(1);
	});

	it("returns null when the month has no sent notice", async () => {
		mocks.from.mockReturnValue(createQueryChain({ data: [] }));
		await expect(runLatest()).resolves.toBeNull();
	});

	it("rejects a row missing its id at the boundary", async () => {
		mocks.from.mockReturnValue(
			createQueryChain({ data: [{ email_status: "sent" }] }),
		);
		await expect(runLatest()).rejects.toBeInstanceOf(DiagnosticError);
	});

	it("routes a PostgREST error through handlePostgrestError", async () => {
		mocks.from.mockReturnValue(
			createQueryChain({ error: { message: "boom" } }),
		);
		await expect(runLatest()).rejects.toMatchObject({
			message: expect.stringContaining("PostgREST error"),
		});
		expect(mocks.handlePostgrestError).toHaveBeenCalledWith(
			{ message: "boom" },
			"tenant notices",
		);
	});
});

describe("tenantNoticeMutations.send", () => {
	const originalFetch = globalThis.fetch;
	const fetchMock = vi.fn<typeof fetch>();

	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://test-supabase");
		mocks.getSession.mockResolvedValue({
			data: { session: { access_token: "owner-token" } },
		});
		globalThis.fetch = fetchMock;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		vi.unstubAllEnvs();
	});

	it("carries its mutation key", () => {
		expect(tenantNoticeMutations.send().mutationKey).toEqual(
			mutationKeys.tenantNotices.send,
		);
	});

	it("posts the exact body with the session Bearer and returns the notice", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(200, {
				success: true,
				noticeId: NOTICE,
				emailedAt: "2026-12-14T16:00:00Z",
			}),
		);

		await expect(send()).resolves.toEqual({
			noticeId: NOTICE,
			emailedAt: "2026-12-14T16:00:00Z",
		});
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("http://test-supabase/functions/v1/send-tenant-notice");
		expect(init.method).toBe("POST");
		expect(init.headers).toEqual({
			Authorization: "Bearer owner-token",
			"Content-Type": "application/json",
		});
		expect(JSON.parse(String(init.body))).toEqual(PAYLOAD);
	});

	it("refuses without a session and calls nothing", async () => {
		mocks.getSession.mockResolvedValue({ data: { session: null } });
		const error = await sendError();
		expect(error).toBeInstanceOf(Error);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("rejects a 200 whose body is not the notice", async () => {
		fetchMock.mockResolvedValue(jsonResponse(200, { success: true }));
		await expect(sendError()).resolves.toBeInstanceOf(DiagnosticError);
	});

	it("maps a 402 to PaywallError for tenant_notice with the gate's reason", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(402, {
				error: "Upgrade required",
				upgrade_url: "/billing/plans?source=tenant_notice_gate",
				reason: "plan",
			}),
		);
		const error = await sendError();
		expect(error).toBeInstanceOf(PaywallError);
		expect(error).toMatchObject({
			feature: "tenant_notice",
			reason: "plan",
			upgradeUrl: "/billing/plans?source=tenant_notice_gate",
		});
	});

	it("keeps subscription_inactive on a 402", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(402, {
				error: "Upgrade required",
				upgrade_url: "/settings?tab=billing",
				reason: "subscription_inactive",
			}),
		);
		await expect(sendError()).resolves.toMatchObject({
			reason: "subscription_inactive",
		});
	});

	it("maps 409 already_sent with the emailedAt the confirm names", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(409, {
				error: "An error occurred",
				code: "already_sent",
				emailedAt: "2026-12-10T15:00:00Z",
			}),
		);
		const error = await sendError();
		expect(error).toBeInstanceOf(TenantNoticeError);
		expect(error).toMatchObject({
			code: "already_sent",
			status: 409,
			emailedAt: "2026-12-10T15:00:00Z",
		});
	});

	it.each([
		["no_tenant_email", 422],
		["email_suppressed", 422],
		["lease_not_found", 404],
		["not_found", 404],
		["invalid_request", 400],
		["invalid_document", 422],
		["email_failed", 502],
	] as const)("maps %s (%i) to its code", async (code, status) => {
		fetchMock.mockResolvedValue(
			jsonResponse(status, { error: "An error occurred", code }),
		);
		await expect(sendError()).resolves.toMatchObject({
			code,
			status,
			emailedAt: null,
		});
	});

	it("maps the limiter's 429 to rate_limited", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(429, { error: "Too many requests" }),
		);
		await expect(sendError()).resolves.toMatchObject({
			code: "rate_limited",
			status: 429,
		});
	});

	it("maps an unknown code, or none, to null and never shows the server text", async () => {
		fetchMock.mockResolvedValue(
			jsonResponse(500, { error: "raw stack trace at db.ts:12", code: "boom" }),
		);
		const error = await sendError();
		expect(error).toBeInstanceOf(TenantNoticeError);
		expect(error).toMatchObject({
			code: null,
			status: 500,
			message: "We couldn't email the notice. Please try again.",
		});
		expect(userFacingErrorMessage(error)).not.toContain("raw stack trace");

		fetchMock.mockResolvedValue(
			new Response("<html>bad gateway</html>", { status: 503 }),
		);
		await expect(sendError()).resolves.toMatchObject({
			code: null,
			status: 503,
		});
	});
});
