/**
 * The tenants and leases lists name their columns (QA 2026-11-28 API-05): both
 * selected `*` at the top level, every column of up to 1,000 rows for readers
 * that use a handful.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: fromMock }),
}));

import { leaseQueries } from "../lease-keys";
import { tenantQueries } from "../tenant-keys";

/** The select string the query on `table` asked for. */
async function selectedColumns(
	table: string,
	run: () => unknown,
): Promise<string> {
	const chain = createQueryChain({ data: [], count: 0 });
	fromMock.mockImplementation((name: string) => {
		expect(name).toBe(table);
		return chain;
	});
	await run();
	const select = chain["select"];
	if (!select) throw new Error("createQueryChain has no select");
	const first = select.mock.calls[0]?.[0];
	if (typeof first !== "string") throw new Error(`${table}: no select call`);
	return first;
}

/** The top-level column list: the select with every embed's parentheses removed. */
function topLevel(select: string): string[] {
	let depth = 0;
	let out = "";
	for (const ch of select) {
		if (ch === "(") depth += 1;
		else if (ch === ")") depth -= 1;
		else if (depth === 0) out += ch;
	}
	return out
		.split(",")
		.map((column) => column.trim())
		.filter((column) => column !== "");
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe("list selects name their columns (API-05)", () => {
	it("tenants: the tenant's own columns, then the lease embed", async () => {
		const select = await selectedColumns("tenants", () =>
			tenantQueries.list().queryFn?.({} as never),
		);
		const columns = topLevel(select);
		expect(columns).not.toContain("*");
		// Every column TenantPostgrestRow (and so mapTenantRow) reads.
		expect(columns).toEqual(
			expect.arrayContaining([
				"id",
				"owner_user_id",
				"first_name",
				"last_name",
				"name",
				"email",
				"phone",
				"status",
				"created_at",
				"updated_at",
				"emergency_contact_name",
				"emergency_contact_phone",
				"emergency_contact_relationship",
				"move_out_date",
				"move_out_reason",
				"lease_tenants",
			]),
		);
	});

	it("leases: exactly the columns the list's readers use, then the embeds", async () => {
		const select = await selectedColumns("leases", () =>
			leaseQueries.list().queryFn?.({} as never),
		);
		expect(topLevel(select)).toEqual([
			"id",
			"unit_id",
			"primary_tenant_id",
			"owner_user_id",
			"lease_status",
			"start_date",
			"end_date",
			"rent_amount",
			"tenant_signed_at",
			"created_at",
			"tenant:primary_tenant_id",
			"unit:units",
		]);
	});
});
