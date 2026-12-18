/**
 * Every unit, property and tenant write refreshes the monthly rent roll
 * (66.5-16). The roll lists every live unit under its live property, with the
 * unit's number, the property's name and address and the tenant's name, so a
 * create, an edit, a soft delete or a move-out can change it, and
 * `rentRollKeys.all` sits under no key those writes otherwise invalidate.
 * The lease writes are pinned by `rent-roll-lease-invalidation.test.tsx`, the
 * ledger writes by `rent-ledger-invalidation.test.tsx`.
 *
 * Hooks: each factory's mutationFn is a no-op; a roll key and an unrelated
 * control key are seeded. Bulk imports (which write past the factories):
 * each config's `invalidateKeys`, the list `useBulkImportMutation` invalidates
 * after a run, must cover the roll key.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { noOpFactories } = vi.hoisted(() => ({
	noOpFactories: <T extends Record<string, unknown>>(actual: T): T =>
		Object.fromEntries(
			Object.keys(actual).map((name) => [
				name,
				() => ({
					mutationKey: ["test", name],
					mutationFn: async () => ({ id: "row-1", name: "Row" }),
				}),
			]),
		) as T,
}));

vi.mock("../query-keys/property-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/property-keys")>();
	return {
		...actual,
		propertyMutations: noOpFactories(actual.propertyMutations),
	};
});
vi.mock("../query-keys/unit-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/unit-keys")>();
	return { ...actual, unitMutations: noOpFactories(actual.unitMutations) };
});
vi.mock("../query-keys/tenant-mutation-options", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("../query-keys/tenant-mutation-options")
		>();
	return { ...actual, tenantMutations: noOpFactories(actual.tenantMutations) };
});

import { propertyBulkImportConfig } from "#components/properties/bulk-import-config";
import { tenantBulkImportConfig } from "#components/tenants/bulk-import-config";
import { unitBulkImportConfig } from "#components/units/bulk-import-config";
import { blogQueries } from "../query-keys/blog-keys";
import { rentRollQueries } from "../query-keys/rent-roll-keys";
import {
	useCreatePropertyMutation,
	useDeletePropertyMutation,
	useUpdatePropertyMutation,
} from "../use-property-mutations";
import {
	useCreateTenantMutation,
	useDeleteTenantMutation,
	useMarkTenantAsMovedOutMutation,
	useUpdateTenantMutation,
} from "../use-tenant-mutations";
import {
	useCreateUnitMutation,
	useDeleteUnitMutation,
	useUpdateUnitMutation,
} from "../use-unit";

const ROLL_KEY: readonly unknown[] = rentRollQueries.month(
	"2026-12",
	"2026-12-14",
).queryKey;
const CONTROL_KEY = blogQueries.reviewQueue().queryKey;

function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	queryClient.setQueryData(ROLL_KEY, { seeded: 1 });
	queryClient.setQueryData(CONTROL_KEY, []);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	return { queryClient, wrapper };
}

const isStale = (client: QueryClient, key: readonly unknown[]) =>
	client.getQueryState(key)?.isInvalidated ?? false;

type Wrapper = (p: { children: ReactNode }) => ReactNode;

const HOOK_CASES: ReadonlyArray<{
	name: string;
	run: (wrapper: Wrapper) => Promise<unknown>;
}> = [
	{
		name: "create property",
		run: (wrapper) =>
			renderHook(() => useCreatePropertyMutation(), {
				wrapper,
			}).result.current.mutateAsync({} as never),
	},
	{
		name: "update property (no label or status sent)",
		run: (wrapper) =>
			renderHook(() => useUpdatePropertyMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "property-1", data: {} } as never),
	},
	{
		name: "rename property",
		run: (wrapper) =>
			renderHook(() => useUpdatePropertyMutation(), {
				wrapper,
			}).result.current.mutateAsync({
				id: "property-1",
				data: { name: "Renamed" },
			} as never),
	},
	{
		name: "soft-delete property through the bulk edit (status inactive)",
		run: (wrapper) =>
			renderHook(() => useUpdatePropertyMutation(), {
				wrapper,
			}).result.current.mutateAsync({
				id: "property-1",
				data: { status: "inactive" },
			} as never),
	},
	{
		name: "delete property",
		run: (wrapper) =>
			renderHook(() => useDeletePropertyMutation(), {
				wrapper,
			}).result.current.mutateAsync("property-1"),
	},
	{
		name: "create unit",
		run: (wrapper) =>
			renderHook(() => useCreateUnitMutation(), {
				wrapper,
			}).result.current.mutateAsync({} as never),
	},
	{
		name: "update unit",
		run: (wrapper) =>
			renderHook(() => useUpdateUnitMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "unit-1", data: {} } as never),
	},
	{
		name: "delete unit",
		run: (wrapper) =>
			renderHook(() => useDeleteUnitMutation(), {
				wrapper,
			}).result.current.mutateAsync("unit-1"),
	},
	{
		name: "create tenant",
		run: (wrapper) =>
			renderHook(() => useCreateTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync({} as never),
	},
	{
		name: "update tenant",
		run: (wrapper) =>
			renderHook(() => useUpdateTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "tenant-1", data: {} }),
	},
	{
		name: "delete tenant",
		run: (wrapper) =>
			renderHook(() => useDeleteTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync("tenant-1"),
	},
	{
		name: "mark tenant moved out",
		run: (wrapper) =>
			renderHook(() => useMarkTenantAsMovedOutMutation(), {
				wrapper,
			}).result.current.mutateAsync({
				id: "tenant-1",
				data: { moveOutDate: "2026-12-14", moveOutReason: "Moved" },
			} as never),
	},
];

const BULK_IMPORTS: ReadonlyArray<{
	name: string;
	keys: ReadonlyArray<readonly unknown[]>;
}> = [
	{ name: "property", keys: propertyBulkImportConfig().invalidateKeys },
	{ name: "unit", keys: unitBulkImportConfig("property-1").invalidateKeys },
	{ name: "tenant", keys: tenantBulkImportConfig().invalidateKeys },
];

describe("a unit, property or tenant write refreshes the rent roll", () => {
	it.each(HOOK_CASES)("$name", async ({ run }) => {
		const { queryClient, wrapper } = setup();
		await run(wrapper);
		expect(isStale(queryClient, ROLL_KEY)).toBe(true);
		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});

	it.each(BULK_IMPORTS)("$name bulk import", async ({ keys }) => {
		const { queryClient } = setup();
		for (const queryKey of keys) {
			await queryClient.invalidateQueries({ queryKey });
		}
		expect(isStale(queryClient, ROLL_KEY)).toBe(true);
		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});
});
