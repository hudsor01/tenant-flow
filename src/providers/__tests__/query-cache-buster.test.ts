/**
 * The persisted query cache is discarded when a cached return shape changes
 * (CLAUDE.md, Data layer: "bump QUERY_CACHE_BUSTER when a cached return shape
 * changes"). financialQueries.balanceSheet moved from a { data, success }
 * wrapper to BalanceSheetResult (66.2-39, part K, v2); the income statement, the
 * cash flow, the year-end report, the tax documents and the property
 * performance queries moved to result unions and rent received (part L, v3);
 * the dashboard, expense and maintenance queries gained the trends, the year
 * over year and the costs the RPCs now compute (part M, v4); the dashboard
 * trends, the lease profitability, the statements' lines and the report
 * queries changed shape again (part N, v5); the tax documents lost their
 * deduction, Schedule E and depreciation fields (part Q, v6); the analytics
 * pages, the report queries and the income statement lost the fields no
 * screen or export reads, unitQueries.list's rows gained the `propertyName`
 * their embedded property gives, maintenanceQueries.list's rows the
 * `propertyName`, `unitNumber` and `tenantName` their embedded unit, property
 * and tenant give, maintenanceQueries.detail the same and the tenant's
 * `tenantEmail` and `tenantPhone`, and leaseQueries.detail its `tenant` and
 * `unit` in place of the raw `tenants` and `units` embeds (fix round 3, v7);
 * the ledger-unavailable results lost the tax year, as-of date, period and
 * year no page read (fix round 4, v8); the tenant rows gained the move-out
 * date and reason (fix round 4, v9); maintenanceQueries.list's rows gained
 * `vendorName` and maintenanceQueries.detail `vendorTrade`, `vendorPhone` and
 * `vendorEmail` (vendor assignment, v10); rentLedgerQueries' entries gained
 * `lateAfter` (v11); maintenanceQueries.expenses' rows gained `created_at`, the
 * time a request's timeline shows an expense added at (QA B-10, v12);
 * leaseQueries.list's rows became LeaseListRow, the columns its readers use
 * (QA API-05, v13); inspectionQueries.detailQuery gained `property` and `unit`
 * (v14); tenantQueries' lease rows gained `unit_id`, which the maintenance
 * form's tenant picker filters on (QA 2026-11-29 F40, v15); the owner
 * dashboard payload lost the overview's separate windowed trends and the
 * financial page's breakdown rows their always-null `change` (66.3 FIX-03,
 * v16); rentLedgerQueries.entries' rows gained `createdAt`, which dates a
 * reversal on the lease timeline (v17). An entry persisted under an older
 * buster would be read back by the new pages as neither shape and drawn as an
 * empty or $0 report until the refetch landed. v18 changed keys, not shapes:
 * the owner-day queries are keyed by the owner's local day (66.3.1), so a v17
 * entry matches no query and the bump drops it rather than leaving it in
 * IndexedDB until the 24-hour max age. v19: get_expense_summary's categories
 * are category slugs the factories label (expenseCategoryLabel), where a v18
 * entry holds vendor names, and the expense list rows gained property_id,
 * unit_id, category and recurrence_id (Phase 66.4). v20: the owner
 * notification settings gained categories.rentLate (Phase 66.5), which a v19
 * entry lacks. v21: the collection rate gained trackedLeases and
 * untrackedLeases and holds the Rent Roll's figures (fix list P0-2), the
 * analytics overview and financial page's figures became year to date
 * (P1-1), and the analytics revenue months are calendar months (P0-3); a v20
 * entry has no counts, an annualized net and the month-early series. v24: the
 * three statements carry security deposits (66.6 DEP-04). v25: the year-end
 * summary and the tax documents carry the deposit money kept. v26: the expense
 * rows gained split_id (phase 77). The
 * buster is module-private, so this reads the source.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(
	join(process.cwd(), "src/providers/query-provider.tsx"),
	"utf8",
);

describe("QUERY_CACHE_BUSTER", () => {
	it("is past v1 to v26, whose entries have old shapes or old keys", () => {
		const buster = /const QUERY_CACHE_BUSTER = "([^"]+)";/.exec(SOURCE)?.[1];
		expect(buster).toBeDefined();
		expect(buster).not.toBe("tenantflow-cache-v1");
		expect(buster).not.toBe("tenantflow-cache-v2");
		expect(buster).not.toBe("tenantflow-cache-v3");
		expect(buster).not.toBe("tenantflow-cache-v4");
		expect(buster).not.toBe("tenantflow-cache-v5");
		expect(buster).not.toBe("tenantflow-cache-v6");
		expect(buster).not.toBe("tenantflow-cache-v7");
		expect(buster).not.toBe("tenantflow-cache-v8");
		expect(buster).not.toBe("tenantflow-cache-v9");
		expect(buster).not.toBe("tenantflow-cache-v10");
		expect(buster).not.toBe("tenantflow-cache-v11");
		expect(buster).not.toBe("tenantflow-cache-v12");
		expect(buster).not.toBe("tenantflow-cache-v13");
		expect(buster).not.toBe("tenantflow-cache-v14");
		expect(buster).not.toBe("tenantflow-cache-v15");
		expect(buster).not.toBe("tenantflow-cache-v16");
		expect(buster).not.toBe("tenantflow-cache-v17");
		expect(buster).not.toBe("tenantflow-cache-v18");
		expect(buster).not.toBe("tenantflow-cache-v19");
		expect(buster).not.toBe("tenantflow-cache-v20");
		expect(buster).not.toBe("tenantflow-cache-v21");
		expect(buster).not.toBe("tenantflow-cache-v22");
		expect(buster).not.toBe("tenantflow-cache-v23");
		expect(buster).not.toBe("tenantflow-cache-v24");
		expect(buster).not.toBe("tenantflow-cache-v25");
		expect(buster).not.toBe("tenantflow-cache-v26");
		expect(buster).toBe("tenantflow-cache-v27");
	});
});
