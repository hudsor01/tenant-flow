/**
 * useSubscriptionStatus maps the caller's users row → SubscriptionStatusResponse
 * in ONE read (QA 2026-11-28 API-01): it used to read users and then call the
 * get_subscription_status RPC, which re-read the same row. Colocated in a
 * dedicated file (not use-billing-mutations.test.ts) because this suite needs
 * its own `#lib/supabase/client` mock.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const isoEnd = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();

const { fromMock, selectMock, eqMock, singleMock, rpcMock } = vi.hoisted(() => {
	const singleMock = vi.fn();
	const eqMock = vi.fn(() => ({ single: singleMock }));
	const selectMock = vi.fn(() => ({ eq: eqMock }));
	const fromMock = vi.fn(() => ({ select: selectMock }));
	return { fromMock, selectMock, eqMock, singleMock, rpcMock: vi.fn() };
});

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: fromMock, rpc: rpcMock }),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: vi
		.fn()
		.mockResolvedValue({ id: "user-1", email: "owner@example.com" }),
}));

import { useSubscriptionStatus } from "./use-billing";

function renderStatus() {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: qc }, children);
	return renderHook(() => useSubscriptionStatus(), { wrapper });
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe("useSubscriptionStatus — one users read (API-01)", () => {
	it("maps a Stripe customer's row and never calls get_subscription_status", async () => {
		singleMock.mockResolvedValue({
			data: {
				stripe_customer_id: "cus_1",
				trial_ends_at: null,
				subscription_status: "active",
				subscription_plan: "price_1TVTaMP3WCR53SdoN4kufrVn",
				subscription_current_period_end: isoEnd,
				subscription_cancel_at_period_end: true,
			},
			error: null,
		});

		const { result } = renderStatus();
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(fromMock).toHaveBeenCalledExactlyOnceWith("users");
		expect(selectMock).toHaveBeenCalledExactlyOnceWith(
			"stripe_customer_id, trial_ends_at, subscription_status, subscription_plan, subscription_current_period_end, subscription_cancel_at_period_end",
		);
		expect(eqMock).toHaveBeenCalledExactlyOnceWith("id", "user-1");
		expect(rpcMock).not.toHaveBeenCalled();
		expect(result.current.data).toEqual({
			subscriptionStatus: "active",
			stripeCustomerId: "cus_1",
			stripePriceId: "price_1TVTaMP3WCR53SdoN4kufrVn",
			currentPeriodEnd: isoEnd,
			cancelAtPeriodEnd: true,
			trialEndsAt: null,
		});
	});

	it("reads only the status and trial for an owner with no Stripe customer", async () => {
		const trialEnd = "2026-12-08T00:00:00+00:00";
		singleMock.mockResolvedValue({
			data: {
				stripe_customer_id: null,
				trial_ends_at: trialEnd,
				subscription_status: "trialing",
				subscription_plan: "max",
				subscription_current_period_end: isoEnd,
				subscription_cancel_at_period_end: true,
			},
			error: null,
		});

		const { result } = renderStatus();
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(result.current.data).toEqual({
			subscriptionStatus: "trialing",
			stripeCustomerId: null,
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
			trialEndsAt: trialEnd,
		});
	});

	it("reads no plan on Free from what the ended subscription left behind", async () => {
		singleMock.mockResolvedValue({
			data: {
				stripe_customer_id: "cus_1",
				trial_ends_at: null,
				subscription_status: "free",
				subscription_plan: "growth",
				subscription_current_period_end: isoEnd,
				subscription_cancel_at_period_end: true,
			},
			error: null,
		});

		const { result } = renderStatus();
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(result.current.data).toEqual({
			subscriptionStatus: "free",
			stripeCustomerId: "cus_1",
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
			trialEndsAt: null,
		});
	});

	it("defaults a null cancel flag to false and an unknown status to none", async () => {
		singleMock.mockResolvedValue({
			data: {
				stripe_customer_id: "cus_2",
				trial_ends_at: null,
				subscription_status: null,
				subscription_plan: null,
				subscription_current_period_end: null,
				subscription_cancel_at_period_end: null,
			},
			error: null,
		});

		const { result } = renderStatus();
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(result.current.data?.subscriptionStatus).toBeNull();
		expect(result.current.data?.cancelAtPeriodEnd).toBe(false);
		expect(result.current.data?.stripePriceId).toBeNull();
	});

	it("fails the query when the read fails", async () => {
		singleMock.mockResolvedValue({
			data: null,
			error: { message: "boom", code: "XX000", details: "", hint: "" },
		});

		const { result } = renderStatus();
		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(rpcMock).not.toHaveBeenCalled();
	});
});
