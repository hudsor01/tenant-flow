/**
 * The setup wizard's saves. The tenancy refreshes every page that shows a
 * tenant, a lease, a unit's occupancy or the rent ledger, and says something
 * only when a later part needs the owner; its quiet saves show no success
 * toast, which would cover the next step's buttons on a phone.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	result: { leaseId: "lease-1", tracked: true, paid: null as boolean | null },
	success: vi.fn(),
	warning: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: { success: mocks.success, warning: mocks.warning, error: vi.fn() },
}));
vi.mock("../query-keys/onboarding-mutation-options", () => ({
	onboardingMutations: {
		recordTenancy: () => ({ mutationFn: async () => mocks.result }),
	},
}));
vi.mock("../query-keys/property-keys", async (importOriginal) => ({
	...(await importOriginal<typeof import("../query-keys/property-keys")>()),
	propertyMutations: {
		create: () => ({ mutationFn: async () => ({ id: "prop-1" }) }),
	},
}));

import { blogQueries } from "../query-keys/blog-keys";
import { leaseQueries } from "../query-keys/lease-keys";
import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import { propertyQueries } from "../query-keys/property-keys";
import { rentRollKeys } from "../query-keys/rent-roll-keys";
import { tenantQueries } from "../query-keys/tenant-keys";
import { unitQueries } from "../query-keys/unit-keys";
import { useRecordTenancyMutation } from "../use-onboarding-mutations";
import { useCreatePropertyMutation } from "../use-property-mutations";

const READERS: ReadonlyArray<readonly unknown[]> = [
	tenantQueries.lists(),
	tenantQueries.count().queryKey,
	leaseQueries.lists(),
	unitQueries.all(),
	propertyQueries.lists(),
	ownerDashboardKeys.all,
	rentRollKeys.all,
];
const CONTROL = blogQueries.reviewQueue().queryKey;

function setup() {
	const client = new QueryClient();
	for (const key of [...READERS, CONTROL]) client.setQueryData(key, []);
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
	return { client, wrapper };
}

async function recordTenancy() {
	const { client, wrapper } = setup();
	const { result } = renderHook(() => useRecordTenancyMutation(), { wrapper });
	await act(async () => {
		await result.current.mutateAsync({} as never);
	});
	return client;
}

beforeEach(() => {
	mocks.result = { leaseId: "lease-1", tracked: true, paid: null };
	mocks.success.mockReset();
	mocks.warning.mockReset();
});

describe("the setup wizard's saves", () => {
	it("refreshes every reader of the tenancy, and nothing else", async () => {
		const client = await recordTenancy();
		for (const key of READERS) {
			expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
		}
		expect(client.getQueryState(CONTROL)?.isInvalidated).toBe(false);
		expect(mocks.success).not.toHaveBeenCalled();
		expect(mocks.warning).not.toHaveBeenCalled();
	});

	it("says when the ledger or the payment still needs the owner", async () => {
		mocks.result = { leaseId: "lease-1", tracked: false, paid: false };
		await recordTenancy();
		expect(mocks.warning.mock.calls[0]?.[0]).toContain("rent tracking");

		mocks.result = { leaseId: "lease-1", tracked: true, paid: false };
		await recordTenancy();
		expect(mocks.warning.mock.calls[1]?.[0]).toContain("payment");
	});

	it("toasts a new property unless the caller is quiet", async () => {
		const { wrapper } = setup();
		const { result } = renderHook(
			() => ({
				loud: useCreatePropertyMutation(),
				quiet: useCreatePropertyMutation({ quiet: true }),
			}),
			{ wrapper },
		);
		await act(async () => {
			await result.current.quiet.mutateAsync({} as never);
		});
		expect(mocks.success).not.toHaveBeenCalled();
		await act(async () => {
			await result.current.loud.mutateAsync({} as never);
		});
		await waitFor(() => expect(mocks.success).toHaveBeenCalled());
	});
});
