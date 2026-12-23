/**
 * The command palette's record search (L-25, E-02): "faucet" found nothing
 * while a maintenance request was titled "Leaky faucet", because the palette
 * indexed six recent properties and tenants only. useCommandSearch searches
 * every record type through its factory, five rows each, deleted ones out.
 *
 * @vitest-environment jsdom
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { useCommandSearch } from "../use-command-search";

const { supabaseFromMock } = vi.hoisted(() => ({
	supabaseFromMock: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: supabaseFromMock }),
}));

const MAINTENANCE_ROW = {
	id: "req-1",
	owner_user_id: "owner-1",
	unit_id: "unit-1",
	tenant_id: "tenant-1",
	title: "Leaky faucet",
	description: "Kitchen sink drips",
	priority: "normal",
	status: "open",
	vendor_id: null,
	requested_by: null,
	assigned_to: null,
	estimated_cost: null,
	scheduled_date: null,
	completed_at: null,
	inspection_date: null,
	inspection_findings: null,
	completion_notes: null,
	inspector_id: null,
	created_at: "2026-11-01T00:00:00Z",
	updated_at: "2026-11-01T00:00:00Z",
	units: {
		unit_number: "4B",
		property_id: "prop-1",
		properties: { name: "Maple Court", status: "active" },
	},
	tenant: { name: "Ana Diaz", first_name: null, last_name: null },
	vendor: null,
};

type Chain = ReturnType<typeof createQueryChain>;

/**
 * A chain per query, kept by table, so each table's filters can be asserted
 * (tenants and units are read twice: their own groups and the lease search).
 */
function mockTables(rows: Partial<Record<string, unknown[]>>) {
	const chains = new Map<string, Chain[]>();
	supabaseFromMock.mockImplementation((table: string) => {
		const data = rows[table] ?? [];
		const chain = createQueryChain({ data, error: null, count: data.length });
		chains.set(table, [...(chains.get(table) ?? []), chain]);
		return chain;
	});
	return {
		/** Every call one method of one table's queries received. */
		calls: (table: string, method: string): unknown[][] =>
			(chains.get(table) ?? []).flatMap(
				(chain) => chain[method]?.mock.calls ?? [],
			),
	};
}

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useCommandSearch", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('finds the maintenance request "faucet" names, as a Maintenance row', async () => {
		const chains = mockTables({ maintenance_requests: [MAINTENANCE_ROW] });

		const { result } = renderHook(() => useCommandSearch("faucet"), {
			wrapper,
		});

		await waitFor(() => expect(result.current.isFetching).toBe(false));
		expect(result.current.groups).toEqual([
			{
				entity: "maintenance",
				heading: "Maintenance",
				items: [
					{
						id: "req-1",
						label: "Leaky faucet",
						subtitle: "Maple Court · Unit 4B",
						href: "/maintenance/req-1",
					},
				],
			},
		]);
		// Title or description, the value quoted for the raw .or() string.
		expect(chains.calls("maintenance_requests", "or")).toContainEqual([
			'title.ilike."%faucet%",description.ilike."%faucet%"',
		]);
		expect(chains.calls("maintenance_requests", "range")).toContainEqual([
			0, 4,
		]);
	});

	it("searches every record type, five rows each, deleted ones excluded", async () => {
		const chains = mockTables({});

		const { result } = renderHook(() => useCommandSearch("maple"), {
			wrapper,
		});

		await waitFor(() => expect(result.current.isFetching).toBe(false));
		expect(result.current.groups).toEqual([]);
		for (const table of ["properties", "tenants", "units", "vendors"]) {
			expect(chains.calls(table, "range")).toContainEqual([0, 4]);
		}
		for (const table of ["properties", "tenants", "units"]) {
			expect(chains.calls(table, "neq")).toContainEqual(["status", "inactive"]);
		}
		expect(chains.calls("units", "ilike")).toContainEqual([
			"unit_number",
			"%maple%",
		]);
		expect(chains.calls("vendors", "ilike")).toContainEqual([
			"name",
			"%maple%",
		]);
	});

	it("reads a lease through its tenant's name or its unit's number", async () => {
		const chains = mockTables({
			tenants: [{ id: "tenant-1" }],
			units: [{ id: "unit-9" }],
			leases: [
				{
					id: "lease-1",
					lease_status: "active",
					tenant: { name: null, first_name: "Ana", last_name: "Diaz" },
					unit: { unit_number: "4B", property: { name: "Maple Court" } },
				},
			],
		});

		const { result } = renderHook(() => useCommandSearch("ana"), {
			wrapper,
		});

		await waitFor(() =>
			expect(
				result.current.groups.find((group) => group.entity === "leases"),
			).toBeDefined(),
		);
		expect(
			result.current.groups.find((group) => group.entity === "leases")?.items,
		).toEqual([
			{
				id: "lease-1",
				label: "Ana Diaz",
				subtitle: "Unit 4B · Maple Court",
				href: "/leases/lease-1",
			},
		]);
		expect(chains.calls("leases", "neq")).toContainEqual([
			"lease_status",
			"inactive",
		]);
		expect(chains.calls("leases", "or")).toContainEqual([
			"primary_tenant_id.in.(tenant-1),unit_id.in.(unit-9)",
		]);
		expect(chains.calls("leases", "limit")).toContainEqual([5]);
	});

	it("escapes a quote in the raw .or() search strings", async () => {
		const chains = mockTables({});

		const { result } = renderHook(() => useCommandSearch('o"neil'), {
			wrapper,
		});

		await waitFor(() => expect(result.current.isFetching).toBe(false));
		expect(chains.calls("maintenance_requests", "or")).toContainEqual([
			'title.ilike."%o\\"neil%",description.ilike."%o\\"neil%"',
		]);
	});

	it("fetches nothing below two characters", () => {
		mockTables({});

		const { result } = renderHook(() => useCommandSearch("f"), { wrapper });

		expect(result.current).toEqual({ groups: [], isFetching: false });
		expect(supabaseFromMock).not.toHaveBeenCalled();
	});
});
