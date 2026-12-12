/**
 * Migration M20 of phase 66.4 (`*_property_performance_pages_comment.sql`,
 * review cycle 25), read as text. get_property_performance_analytics'
 * comment said each keyset page "computes only its own properties", but rent
 * received is summed over the window for every property on each page (its
 * inactive-property check reads it). M20 restates the comment with that
 * sentence corrected and changes nothing else.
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

const KEYSET = code(migration("_property_performance_keyset.sql"));
const M20 = code(migration("_property_performance_pages_comment.sql"));

/** The function comment a migration sets. */
function functionComment(sql: string): string {
	const match =
		/comment on function public\.get_property_performance_analytics\(uuid, uuid, text, integer, date, boolean, uuid\) is '((?:[^']|'')*)';/.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return match?.[1] ?? "";
}

const OLD_CLAIM =
	"at most p_limit, and each page computes only its own properties; p_after_property_id";
const NEW_CLAIM =
	"at most p_limit; each page computes occupancy and expenses for its own properties only, while rent received is summed over the window for every property on each page (the inactive-property check reads it); p_after_property_id";

describe("M20: what a keyset page of property performance reads", () => {
	it("is one comment statement and nothing else", () => {
		expect(M20.replace(/'(?:[^']|'')*'/, "''")).toBe(
			"comment on function public.get_property_performance_analytics(uuid, uuid, text, integer, date, boolean, uuid) is '';",
		);
	});

	it("changes only the keyset sentence of the comment it replaces", () => {
		const before = functionComment(KEYSET);
		const after = functionComment(M20);
		expect(before).toContain(OLD_CLAIM);
		expect(after).toContain(NEW_CLAIM);
		expect(after.replace(NEW_CLAIM, OLD_CLAIM)).toBe(before);
	});

	it("says what the body does: receipts summed before the page is known", () => {
		const receipts = KEYSET.indexOf("property_receipts AS (");
		const listed = KEYSET.indexOf("listed_properties AS (");
		expect(receipts).toBeGreaterThan(-1);
		expect(listed).toBeGreaterThan(receipts);
		// The page limit is in the list, after the receipts are summed.
		expect(
			KEYSET.indexOf("LIMIT CASE WHEN p_keyset IS TRUE", listed),
		).toBeGreaterThan(listed);
		expect(KEYSET).toContain(
			"EXISTS (SELECT 1 FROM property_receipts pr WHERE pr.prop_id = p.id)",
		);
	});

	it("reports the old wording (planted negative)", () => {
		expect(functionComment(KEYSET)).not.toContain(NEW_CLAIM);
	});
});
