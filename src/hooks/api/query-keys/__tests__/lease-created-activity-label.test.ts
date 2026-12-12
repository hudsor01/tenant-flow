/**
 * The "Lease created" activity row names its lease the way every lifecycle
 * row does (dashboard audit 2026-12-12).
 *
 * public.lease_activity_unit_label (migration *_lease_created_activity_label)
 * builds "<property> · <unit>" for log_lease_created_activity, while
 * log_lease_lifecycle_activity keeps its own inline copy of the same rule.
 * The dashboard lists both rows side by side, so the two copies must label a
 * unit identically: this test compares them line for line.
 *
 * Files are found by name, not version, so renaming a migration to its
 * production version keeps this test pointed at it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

/** The newest migration that (re)defines a function holds its live body. */
function latestBody(name: string): string {
	const defines = new RegExp(`function public\\.${name}\\(`);
	const files = readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort()
		.filter((f) => defines.test(readFileSync(join(MIGRATIONS, f), "utf8")));
	const sql = readFileSync(join(MIGRATIONS, files.at(-1) ?? ""), "utf8");
	const body = new RegExp(
		`function public\\.${name}\\([^)]*\\)[\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$`,
	).exec(sql)?.[1];
	expect(body).toBeTruthy();
	return body ?? "";
}

/** The trim-and-prefix rule: from the first js_trim to the prefix's end if. */
function labelRule(body: string): string {
	const start = body.indexOf("v_property := nullif(public.js_trim(v_property)");
	const prefix = "v_unit := 'Unit ' || v_unit;";
	const end = body.indexOf("end if;", body.indexOf(prefix));
	expect(start).toBeGreaterThan(-1);
	expect(end).toBeGreaterThan(start);
	return body
		.slice(start, end + "end if;".length)
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"))
		.join("\n");
}

describe("lease_activity_unit_label", () => {
	const helper = latestBody("lease_activity_unit_label");
	const lifecycle = latestBody("log_lease_lifecycle_activity");

	it("trims and prefixes a unit exactly as log_lease_lifecycle_activity does", () => {
		expect(labelRule(helper)).toBe(labelRule(lifecycle));
	});

	it("joins property and unit with a middle dot, as the lifecycle rows do", () => {
		expect(helper).toContain(
			"return v_property || ' ' || chr(183) || ' ' || v_unit;",
		);
		expect(lifecycle).toContain(
			"v_description := v_property || ' ' || chr(183) || ' ' || v_unit;",
		);
	});

	it("is callable by no client role", () => {
		expect(migration("_lease_created_activity_label.sql")).toContain(
			"revoke all on function public.lease_activity_unit_label(uuid) from public, anon, authenticated;",
		);
	});
});

describe("log_lease_created_activity", () => {
	const body = latestBody("log_lease_created_activity");

	it("labels the new lease's row with its property and unit", () => {
		expect(body).toContain("public.lease_activity_unit_label(new.unit_id)");
		expect(body).not.toMatch(/'Lease created',\s*null/);
	});

	it("backfills only unlabeled 'Lease created' rows", () => {
		const sql = migration("_lease_created_activity_label.sql");
		expect(sql).toMatch(
			/update public\.activity a[\s\S]*a\.title = 'Lease created'[\s\S]*a\.description is null/,
		);
	});
});
