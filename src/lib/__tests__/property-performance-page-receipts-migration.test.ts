/**
 * Migration M24 of phase 66.4 (`*_property_performance_page_receipts.sql`,
 * review cycle 34), read as text. Each keyset page of
 * get_property_performance_analytics summed rent received over every
 * property of the owner, through rent_ledger_receipts(p_user_id), which reads
 * all of their receipts. M24 adds rent_ledger_receipts_of_properties (the
 * same receipts, for some properties and dates, read by index from the
 * properties' units) and sums the page's own properties' receipts with it.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

const M24 = code(migration("_property_performance_page_receipts.sql"));
const KEYSET = code(migration("_property_performance_keyset.sql"));
const LEDGER = code(migration("_billing_insights_from_rent_ledger.sql"));

/** A function body (between its $function$ quotes) by its name. */
function body(sql: string, name: string): string {
	const start = sql.search(new RegExp(`function public\\.${name}\\(`, "i"));
	expect(start).toBeGreaterThan(-1);
	const open = sql.indexOf("$function$", start);
	const close = sql.indexOf("$function$", open + 1);
	return sql.slice(open, close);
}

describe("M24: a keyset page sums its own properties' rent", () => {
	it("reads the receipts rent_ledger_receipts does, for some properties and dates, by index", () => {
		const leaf = body(M24, "rent_ledger_receipts_of_properties");
		expect(leaf).toContain(
			"from units u join leases l on l.unit_id = u.id join rent_receipts rr on rr.lease_id = l.id where u.property_id = any(p_property_ids) and l.owner_user_id = p_owner_id and l.lease_status <> 'inactive' and rr.owner_user_id = p_owner_id and rr.received_date >= p_from and rr.received_date <= p_to;",
		);
		// rent_ledger_receipts' own rules: the owner's receipts, on their
		// leases that are not inactive, with the property of the lease's unit.
		expect(LEDGER).toContain(
			"where l.owner_user_id = p_owner_id and l.lease_status <> 'inactive'",
		);
		expect(LEDGER).toContain("where rr.owner_user_id = p_owner_id");
		// Executable by no role but its owner, as the helpers it mirrors.
		expect(M24).toContain(
			"revoke all on function public.rent_ledger_receipts_of_properties(uuid, uuid[], date, date) from public, anon, authenticated, service_role;",
		);
		expect(LEDGER).toContain(
			"revoke all on function public.rent_ledger_receipts(uuid) from public, anon, authenticated, service_role;",
		);
	});

	it("sums only the listed properties' receipts, and checks a deleted one by its own", () => {
		const perf = body(M24, "get_property_performance_analytics");
		expect(perf).not.toContain("rent_ledger_receipts(p_user_id)");
		expect(perf).toContain(
			"FROM public.rent_ledger_receipts_of_properties( p_user_id, ARRAY(SELECT lp.prop_id FROM listed_properties lp), v_start_date, v_end_date) lr",
		);
		expect(perf).toContain(
			"EXISTS (SELECT 1 FROM public.rent_ledger_receipts_of_properties( p_user_id, ARRAY[p.id], v_start_date, v_end_date))",
		);
		// The list is decided before the receipts are summed.
		expect(perf.indexOf("listed_properties AS (")).toBeLessThan(
			perf.indexOf("property_receipts AS ("),
		);
	});

	it("is otherwise the keyset body, and the comment says each page reads its own", () => {
		const unchanged = (sql: string) =>
			body(sql, "get_property_performance_analytics").slice(
				body(sql, "get_property_performance_analytics").indexOf(
					"property_expenses AS (",
				),
			);
		expect(unchanged(M24)).toBe(unchanged(KEYSET));
		expect(M24).toContain(
			"each page computes occupancy, expenses and rent received for its own properties only (rent_ledger_receipts_of_properties)",
		);
	});

	// Every comment is one well-formed literal: a lone quote in one (cycle
	// 34's first apply) ends the string early and the migration fails.
	it("quotes each comment as one literal", () => {
		const comments = M24.match(/comment on function [^;]*? is '/g) ?? [];
		expect(comments).toHaveLength(2);
		const literals =
			M24.match(/comment on function [^;]*? is '((?:[^']|'')*)';/g) ?? [];
		expect(literals).toHaveLength(2);
	});

	it("reports the keyset body as summing every receipt (planted negative)", () => {
		expect(body(KEYSET, "get_property_performance_analytics")).toContain(
			"rent_ledger_receipts(p_user_id)",
		);
	});
});
