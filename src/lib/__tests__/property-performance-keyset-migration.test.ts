/**
 * Migration M12 of phase 66.4 (`*_property_performance_keyset.sql`, review
 * cycle 8), read as text, against the body it replaces: M4's
 * get_property_performance_analytics (`*_expense_readers.sql`), whose
 * md5(prosrc) is production's (888ade9863f43076516d449ed2366c91 on
 * 2026-12-07), and the comment M4's predecessor gave it
 * (`*_owner_local_dates_analytics.sql`, production's on the same day).
 *
 * The SQL runs only in Postgres (the replay gate pages owner C's portfolio
 * and compares owner A's keyset rows with the default call's), so this pins
 * what would do harm if it drifted:
 * - The body is M4's with only the stated changes: two trailing parameters,
 *   the 22023 refusal of a cursor without p_keyset, the property list's
 *   cursor filter and keyset ORDER BY and LIMIT, the property list asking
 *   for a soft-deleted property's expense with EXISTS so that
 *   property_expenses sums only the listed properties after it, and the
 *   final ORDER BY's keyset branch. With those taken out the bodies are
 *   identical, so no figure, window or guard moved.
 * - Without p_keyset every change is inert: the property list's ORDER BY and
 *   LIMIT are NULL, the final ORDER BY is the name, and the cursor filter
 *   holds for every row (the cursor is NULL or refused).
 * - The old 5-argument signature is dropped, the new one created with the
 *   old ACL (EXECUTE for authenticated and service_role only), and the old
 *   comment kept, word for word but for total_expenses (any property cost,
 *   not maintenance only), with one sentence added.
 * - The file controls no transaction and is pure ASCII.
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: M12 is renamed to its
 * production version after the apply.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

const M12 = migration("_property_performance_keyset.sql");
const M4 = migration("_expense_readers.sql");
const COMMENT_BASE = migration("_owner_local_dates_analytics.sql");

const NAME = "get_property_performance_analytics";
const OLD_SIGNATURE = "uuid, uuid, text, integer, date";
const NEW_SIGNATURE = "uuid, uuid, text, integer, date, boolean, uuid";

/** `NAME`'s CREATE statement in `sql`, from CREATE to `$function$;`. */
function functionText(sql: string): string {
	const start = sql.search(
		new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${NAME}\\(`),
	);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	expect(end).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

/** The body between the `$function$` quotes, as Postgres stores it (prosrc). */
function prosrc(text: string): string {
	const open = text.indexOf("$function$") + "$function$".length;
	return text.slice(open, text.lastIndexOf("$function$"));
}

const SIGNATURE_OLD = `CREATE OR REPLACE FUNCTION public.${NAME}(p_user_id uuid, p_property_id uuid DEFAULT NULL::uuid, p_timeframe text DEFAULT '30d'::text, p_limit integer DEFAULT NULL::integer, p_today date DEFAULT CURRENT_DATE)`;
const SIGNATURE_NEW = `CREATE FUNCTION public.${NAME}(p_user_id uuid, p_property_id uuid DEFAULT NULL::uuid, p_timeframe text DEFAULT '30d'::text, p_limit integer DEFAULT NULL::integer, p_today date DEFAULT CURRENT_DATE, p_keyset boolean DEFAULT false, p_after_property_id uuid DEFAULT NULL::uuid)`;

/** The cursor refusal, as inserted after the access guard. */
const CURSOR_REFUSAL = `  -- A keyset page (see the header): p_after_property_id only with p_keyset.
  IF p_after_property_id IS NOT NULL AND p_keyset IS NOT TRUE THEN
    RAISE EXCEPTION 'p_after_property_id is a keyset cursor: pass p_keyset true with it'
      USING ERRCODE = '22023';
  END IF;
`;
const CURSOR_FILTER =
	"      AND (p_after_property_id IS NULL OR p.id > p_after_property_id)\n";
const LIST_KEYSET = `    -- A keyset page: the first p_limit properties by id. One row each below.
    ORDER BY CASE WHEN p_keyset IS TRUE THEN p.id END
    LIMIT CASE WHEN p_keyset IS TRUE THEN p_limit END
`;
const FINAL_ORDER_NEW = `  ORDER BY CASE WHEN p_keyset IS TRUE THEN NULL ELSE po.prop_name END,
    CASE WHEN p_keyset IS TRUE THEN po.prop_id END
  LIMIT p_limit;`;
const FINAL_ORDER_OLD = "  ORDER BY po.prop_name LIMIT p_limit;";

/**
 * M4's property_expenses (every property's sum and count) and property list
 * (reading that count), in that order.
 */
const EXPENSES_AND_LIST_OLD = `  -- Each of the owner's properties' expenses dated in the window, and how
  -- many there are (whatever the property's status: THE PROPERTY LIST picks).
  property_expenses AS (
    SELECT p.id AS prop_id, COALESCE(SUM(e.amount), 0)::numeric AS expenses,
      COUNT(e.id) AS expense_count
    FROM properties p
    LEFT JOIN expenses e ON e.property_id = p.id AND e.owner_user_id = p_user_id
      AND e.status <> 'inactive'
      AND e.expense_date >= v_start_date AND e.expense_date <= v_end_date
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
    GROUP BY p.id
  ),
  -- THE PROPERTY LIST (see the header): not soft-deleted, or, for an
  -- explicit range, soft-deleted with a receipt or an expense in it.
  listed_properties AS (
    SELECT p.id AS prop_id
    FROM properties p
    LEFT JOIN property_expenses pe ON pe.prop_id = p.id
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
      AND (p.status <> 'inactive'
        OR (v_range AND (EXISTS (SELECT 1 FROM property_receipts pr WHERE pr.prop_id = p.id)
                         OR pe.expense_count > 0)))
  ),
`;

/**
 * M12's property list (an expense in the range asked with EXISTS, then the
 * page: CURSOR_FILTER and LIST_KEYSET), then property_expenses over the
 * listed properties only.
 */
const LIST_AND_EXPENSES_NEW = `  -- THE PROPERTY LIST (see the header): not soft-deleted, or, for an
  -- explicit range, soft-deleted with a receipt or an expense in it.
  listed_properties AS (
    SELECT p.id AS prop_id
    FROM properties p
    WHERE p.owner_user_id = p_user_id AND (p_property_id IS NULL OR p.id = p_property_id)
      AND (p.status <> 'inactive'
        OR (v_range AND (EXISTS (SELECT 1 FROM property_receipts pr WHERE pr.prop_id = p.id)
                         OR EXISTS (SELECT 1 FROM expenses e
                                    WHERE e.property_id = p.id AND e.owner_user_id = p_user_id
                                      AND e.status <> 'inactive'
                                      AND e.expense_date >= v_start_date
                                      AND e.expense_date <= v_end_date))))
${CURSOR_FILTER}${LIST_KEYSET}  ),
  -- Each listed property's expenses dated in the window.
  property_expenses AS (
    SELECT lp.prop_id, COALESCE(SUM(e.amount), 0)::numeric AS expenses
    FROM listed_properties lp
    LEFT JOIN expenses e ON e.property_id = lp.prop_id AND e.owner_user_id = p_user_id
      AND e.status <> 'inactive'
      AND e.expense_date >= v_start_date AND e.expense_date <= v_end_date
    GROUP BY lp.prop_id
  ),
`;

/** Count the occurrences of `needle` in `text`. */
function count(text: string, needle: string): number {
	return text.split(needle).length - 1;
}

/** M12's function with every stated change taken out. */
function withoutKeyset(text: string): string {
	return text
		.replace(SIGNATURE_NEW, SIGNATURE_OLD)
		.replace(CURSOR_REFUSAL, "")
		.replace(LIST_AND_EXPENSES_NEW, EXPENSES_AND_LIST_OLD)
		.replace(FINAL_ORDER_NEW, FINAL_ORDER_OLD);
}

const NEW_FN = functionText(M12);
const OLD_FN = functionText(M4);

/** The SQL string literal of `NAME`'s comment in `sql`, unquoted. */
function commentOf(sql: string, signature: string): string {
	const head = `comment on function public.${NAME}(${signature}) is\n  '`;
	const start = sql.indexOf(head);
	expect(start).toBeGreaterThanOrEqual(0);
	const from = start + head.length;
	const end = sql.indexOf("';\n", from);
	return sql.slice(from, end).replaceAll("''", "'");
}

describe("M12: the body is production's with only the keyset changes", () => {
	it("starts from production's body (md5 of M4's prosrc)", () => {
		expect(createHash("md5").update(prosrc(OLD_FN)).digest("hex")).toBe(
			"888ade9863f43076516d449ed2366c91",
		);
	});

	it("makes each stated change once: the page is the property list's, before any sum", () => {
		expect(count(NEW_FN, SIGNATURE_NEW)).toBe(1);
		expect(count(NEW_FN, CURSOR_REFUSAL)).toBe(1);
		expect(count(NEW_FN, CURSOR_FILTER)).toBe(1);
		expect(count(NEW_FN, LIST_KEYSET)).toBe(1);
		expect(count(NEW_FN, LIST_AND_EXPENSES_NEW)).toBe(1);
		expect(count(NEW_FN, FINAL_ORDER_NEW)).toBe(1);
		// No CTE before the property list reads properties or expenses.
		const list = NEW_FN.indexOf("  listed_properties AS (");
		expect(NEW_FN.slice(0, list)).not.toMatch(/FROM properties|JOIN expenses/);
	});

	it("is M4's function with those changes taken out", () => {
		expect(withoutKeyset(NEW_FN)).toBe(OLD_FN);
	});

	it("refuses the cursor after the access guard, before any read", () => {
		const guard = NEW_FN.indexOf(
			"RAISE EXCEPTION 'Access denied: cannot request data for another user';",
		);
		const refusal = NEW_FN.indexOf(CURSOR_REFUSAL);
		expect(guard).toBeGreaterThan(-1);
		expect(refusal).toBeGreaterThan(guard);
		expect(refusal).toBeLessThan(NEW_FN.indexOf("RETURN QUERY"));
	});

	it("keeps SECURITY DEFINER and the pinned search_path", () => {
		const attributes = NEW_FN.slice(0, NEW_FN.indexOf("AS $function$"));
		expect(attributes).toContain(" SECURITY DEFINER\n");
		expect(attributes).toContain(" SET search_path TO 'public'\n");
	});

	it("reports a body that changed anything beside the keyset", () => {
		const planted = NEW_FN.replace(
			"FROM property_occupancy po",
			"FROM property_occupancy po WHERE po.occ_rate >= 0",
		);
		expect(withoutKeyset(planted)).not.toBe(OLD_FN);
		const plantedSum = NEW_FN.replace(
			"SELECT lp.prop_id, COALESCE(SUM(e.amount), 0)::numeric AS expenses",
			"SELECT lp.prop_id, COALESCE(SUM(e.amount), 0)::numeric * 2 AS expenses",
		);
		expect(withoutKeyset(plantedSum)).not.toBe(OLD_FN);
	});

	it("reports a property list that lost its cursor filter or its keyset LIMIT", () => {
		const noListFilter = NEW_FN.replace(CURSOR_FILTER, "");
		expect(count(noListFilter, LIST_AND_EXPENSES_NEW)).toBe(0);
		const noListLimit = NEW_FN.replace(LIST_KEYSET, "");
		expect(count(noListLimit, LIST_AND_EXPENSES_NEW)).toBe(0);
	});
});

describe("M12: the signature, the ACL and the comment", () => {
	const code = M12.replace(/--[^\n]*/g, "");

	it("drops the 5-argument signature before creating the 7-argument one", () => {
		const drop = code.indexOf(
			`drop function public.${NAME}(${OLD_SIGNATURE});`,
		);
		const create = code.indexOf(SIGNATURE_NEW);
		expect(drop).toBeGreaterThan(-1);
		expect(create).toBeGreaterThan(drop);
		expect(code).not.toMatch(/drop function [^;]*if exists/i);
	});

	it("restores the old ACL: EXECUTE for authenticated and service_role, none for PUBLIC or anon", () => {
		expect(code).toContain(
			`revoke all on function public.${NAME}(${NEW_SIGNATURE}) from public, anon, authenticated;`,
		);
		expect(code).toContain(
			`grant execute on function public.${NAME}(${NEW_SIGNATURE}) to authenticated, service_role;`,
		);
		expect([...code.matchAll(/\bgrant /g)]).toHaveLength(1);
	});

	it("keeps production's comment word for word but for total_expenses, and adds one sentence on the keyset pages", () => {
		const old = commentOf(COMMENT_BASE, OLD_SIGNATURE).replace(
			"total_expenses: the property's maintenance expenses dated in the window.",
			"total_expenses: the property's expenses dated in the window (any property cost, maintenance or not).",
		);
		const now = commentOf(M12, NEW_SIGNATURE);
		expect(old).not.toContain("maintenance expenses");
		expect(now.startsWith(old)).toBe(true);
		expect(now.slice(old.length)).toBe(
			" Keyset pages: with p_keyset true the rows come by property_id, only those after p_after_property_id when it is given, at most p_limit, and each page computes only its own properties; p_after_property_id without p_keyset is refused with 22023.",
		);
	});

	it("says in its header that callers with named arguments keep working", () => {
		expect(M12).toContain(
			"the two new ones default, so an existing call resolves to the new\n--    function and reads what it read.",
		);
	});

	it("is pure ASCII and controls no transaction", () => {
		expect([...M12].every((ch) => ch.charCodeAt(0) < 128)).toBe(true);
		expect(code).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
	});
});
