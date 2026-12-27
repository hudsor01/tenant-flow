/**
 * A tenant's first and last name are separate columns, so a search for the
 * full name has to match word by word in the tenants list and lease search.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { leaseQueries } from "../lease-keys";
import { tenantQueries } from "../tenant-keys";

const anyColumn = (columns: string[], word: string) =>
	`or(${columns.map((column) => `${column}.ilike."%${word}%"`).join(",")})`;

const chain = createQueryChain({ data: [], error: null, count: 0 });

beforeEach(() => {
	chain.or?.mockClear();
	mockFrom.mockReturnValue(chain);
});

it("finds a tenant by full name in the tenants list", async () => {
	await new QueryClient().query(
		tenantQueries.list({ search: "Daniel Brooks" }),
	);
	const columns = ["name", "email", "first_name", "last_name"];
	expect(chain.or).toHaveBeenCalledExactlyOnceWith(
		`and(${anyColumn(columns, "Daniel")},${anyColumn(columns, "Brooks")})`,
	);
});

it("finds a lease by its tenant's full name", async () => {
	await new QueryClient().query(leaseQueries.search("Daniel Brooks"));
	const columns = ["name", "first_name", "last_name"];
	expect(chain.or).toHaveBeenCalledExactlyOnceWith(
		`and(${anyColumn(columns, "Daniel")},${anyColumn(columns, "Brooks")})`,
	);
});
