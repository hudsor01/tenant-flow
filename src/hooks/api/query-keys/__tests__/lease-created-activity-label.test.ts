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

/** Trimmed, non-empty, non-comment lines of a body. */
function codeLines(body: string): string[] {
	return body
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

/**
 * The whole labeling rule, from the units/properties select to the
 * coalesce fallback, in one canonical form:
 * - the unit id is `<unit_id>` (`p_unit_id` in the helper, `new.unit_id` in
 *   the trigger);
 * - the result is `<label> := ...` (`return ...` in the helper,
 *   `v_description := ...` in the trigger);
 * - the helper's early return (`return a; end if; return b;`) is the
 *   trigger's `if ... a; else b; end if;`, the same choice.
 */
function labelRule(body: string): string[] {
	const lines = codeLines(body);
	const start = lines.findIndex((line) =>
		line.startsWith("select p.name, u.unit_number"),
	);
	expect(start).toBeGreaterThan(-1);
	const fallback = lines.findIndex(
		(line, i) => i > start && line.includes("coalesce("),
	);
	expect(fallback).toBeGreaterThan(start);
	let rule = lines.slice(start, fallback + 1);
	if (lines[fallback + 1] === "end if;") rule.push("end if;");
	const last = rule.at(-1) ?? "";
	if (last.startsWith("return ") && rule.at(-2) === "end if;") {
		rule = [...rule.slice(0, -2), "else", last, "end if;"];
	}
	return rule.map((line) =>
		line
			.replace(/\b(p_unit_id|new\.unit_id)\b/g, "<unit_id>")
			.replace(/^(return|v_description :=) /, "<label> := "),
	);
}

describe("lease_activity_unit_label", () => {
	const helper = latestBody("lease_activity_unit_label");
	const lifecycle = latestBody("log_lease_lifecycle_activity");

	it("labels a unit exactly as log_lease_lifecycle_activity does", () => {
		const rule = labelRule(helper);
		expect(rule).toEqual(labelRule(lifecycle));
		// Every step of the rule is inside the compared range.
		expect(rule[0]).toBe("select p.name, u.unit_number");
		expect(rule).toContain("left join properties p on p.id = u.property_id");
		expect(rule).toContain("where u.id = <unit_id>;");
		expect(rule).toContain("v_unit := 'Unit ' || v_unit;");
		expect(rule.slice(-3)).toEqual([
			"else",
			"<label> := coalesce(v_property, v_unit);",
			"end if;",
		]);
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

	it("backfills only unlabeled 'Lease created' rows, from their lease", () => {
		const sql = migration("_lease_created_activity_label.sql");
		const update = /update public\.activity a\b[\s\S]*?;/.exec(sql)?.[0];
		expect(update?.replace(/\s+/g, " ")).toBe(
			[
				"update public.activity a",
				"set description = public.lease_activity_unit_label(l.unit_id)",
				"from public.leases l",
				"where a.entity_type = 'lease'",
				"and a.title = 'Lease created'",
				"and a.description is null",
				"and a.entity_id = l.id;",
			].join(" "),
		);
	});
});
