/**
 * The database titles a lease lifecycle change as the app reads it (FIX-02),
 * and trims unit numbers and property names as JavaScript does (UNIT-01/02).
 *
 * log_lease_lifecycle_activity() (migration *_lease_lifecycle_activity) writes
 * each change's title into an activity row, and leaseQueries.history reads the
 * rows back with `.in("title", LEASE_LIFECYCLE_TITLES)`. A title on one side
 * only would either never be read or be rejected by the mapper, and the
 * timeline would lose that change.
 *
 * public.js_trim (migration *_js_trim_units_properties) is the one trim the
 * database uses: the units and properties triggers, the units uniqueness
 * index and the lifecycle trigger all call it, and it must trim exactly what
 * String.prototype.trim trims (formatUnitLabel, the forms' own `.trim()`).
 *
 * Files are found by name, not version, so renaming a migration to its
 * production version keeps this test pointed at it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEASE_LIFECYCLE_TITLES } from "../lease-history-mapper";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

function withoutComments(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join("\n");
}

const DEFINES_TRIGGER_FUNCTION =
	/create\s+or\s+replace\s+function\s+public\.log_lease_lifecycle_activity\s*\(\)/i;

const DEFINES_JS_TRIM =
	/create\s+(or\s+replace\s+)?function\s+public\.js_trim\s*\(/i;

/**
 * The code points a SQL bracket class like `[\t\n \u00a0\u2000-\u200a]`
 * matches, read from its source text (escapes \t \n \v \f \r, \uXXXX,
 * literal characters, and `a-b` ranges).
 */
function classCodePoints(source: string): Set<number> {
	const simple: Record<string, number> = { t: 9, n: 10, v: 11, f: 12, r: 13 };
	const atoms: number[] = [];
	const ranges: Array<[number, number]> = [];
	let i = 0;
	const atom = (): number => {
		if (source[i] === "\\") {
			const letter = source[i + 1] ?? "";
			if (letter === "u") {
				const code = Number.parseInt(source.slice(i + 2, i + 6), 16);
				i += 6;
				return code;
			}
			i += 2;
			const code = simple[letter];
			if (code === undefined) throw new Error(`unknown escape \\${letter}`);
			return code;
		}
		const code = source.codePointAt(i) ?? 0;
		i += 1;
		return code;
	};
	while (i < source.length) {
		const from = atom();
		if (source[i] === "-" && i + 1 < source.length) {
			i += 1;
			ranges.push([from, atom()]);
		} else {
			atoms.push(from);
		}
	}
	const points = new Set(atoms);
	for (const [from, to] of ranges) {
		for (let c = from; c <= to; c += 1) points.add(c);
	}
	return points;
}

/** The BMP code points String.prototype.trim removes (surrogates skipped). */
function jsTrimCodePoints(): Set<number> {
	const points = new Set<number>();
	for (let c = 0; c <= 0xffff; c += 1) {
		if (c >= 0xd800 && c <= 0xdfff) continue;
		if (String.fromCodePoint(c).trim() === "") points.add(c);
	}
	return points;
}

function sameCodePoints(a: Set<number>, b: Set<number>): boolean {
	return a.size === b.size && [...a].every((c) => b.has(c));
}

/**
 * The newest migration that (re)defines a function: that body is the live
 * one (20261201125304 replaced 20261201004013's trim, and the js_trim
 * migration replaced 20261201125304's).
 */
function latestDefinition(defines: RegExp): string {
	const files = readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort()
		.filter((f) => defines.test(readFileSync(join(MIGRATIONS, f), "utf8")));
	expect(files.length).toBeGreaterThan(0);
	return readFileSync(join(MIGRATIONS, files.at(-1) ?? ""), "utf8");
}

describe("log_lease_lifecycle_activity", () => {
	const sql = migration("_lease_lifecycle_activity.sql");
	const body = withoutComments(
		/function public\.log_lease_lifecycle_activity\(\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/.exec(
			latestDefinition(DEFINES_TRIGGER_FUNCTION),
		)?.[1] ?? "",
	);
	const titles = [...body.matchAll(/(?:then|else) '([^']+)'/g)].map(
		(m) => m[1] ?? "",
	);

	it("writes exactly the titles the app reads, each once", () => {
		expect(titles).toHaveLength(LEASE_LIFECYCLE_TITLES.length);
		expect([...titles].sort()).toEqual([...LEASE_LIFECYCLE_TITLES].sort());
	});

	it("writes no row for a soft delete or a send for signature", () => {
		expect(body).toContain("when new.lease_status = 'inactive' then null");
		expect(body).toContain(
			"when old.lease_status = 'draft' and new.lease_status = 'pending_signature' then null",
		);
	});

	it("writes a lease activity row for the lease's owner", () => {
		expect(body).toContain(
			"values (new.owner_user_id, 'leases', 'lease', new.id, v_title, v_description, now())",
		);
	});

	it("trims the property and unit through public.js_trim, with no inline class or btrim", () => {
		expect(body).toContain(
			"v_property := nullif(public.js_trim(v_property), '');",
		);
		expect(body).toContain("v_unit := nullif(public.js_trim(v_unit), '');");
		expect(body).not.toContain("regexp_replace(");
		expect(body).not.toContain("btrim(");
	});

	it("drops the orphan signature logger", () => {
		expect(sql).toContain(
			"drop function if exists public.log_lease_signature_activity();",
		);
	});
});

describe("public.js_trim", () => {
	const source = latestDefinition(DEFINES_JS_TRIM);
	const definition =
		/function public\.js_trim\(p_value text\)([\s\S]*?)\$\$([\s\S]*?)\$\$/.exec(
			source,
		);
	const header = definition?.[1] ?? "";
	const fnBody = definition?.[2] ?? "";
	const classes =
		/regexp_replace\(p_value, '\^\[([^\]]+)\]\+\|\[([^\]]+)\]\+\$', '', 'g'\)/.exec(
			fnBody,
		);
	const leading = classes?.[1] ?? "";
	const trailing = classes?.[2] ?? "";

	it("trims exactly the code points String.prototype.trim trims", () => {
		expect(classes).not.toBeNull();
		expect(trailing).toBe(leading);
		const sqlSet = classCodePoints(leading);
		const jsSet = jsTrimCodePoints();
		expect([...sqlSet].sort((a, b) => a - b)).toEqual(
			[...jsSet].sort((a, b) => a - b),
		);
		expect(sameCodePoints(sqlSet, jsSet)).toBe(true);
	});

	it("rejects a class that misses one code point (planted negative)", () => {
		const ideographicSpace = `\\u${(0x3000).toString(16)}`;
		expect(leading).toContain(ideographicSpace);
		const planted = classCodePoints(leading.replace(ideographicSpace, ""));
		expect(planted.has(0x3000)).toBe(false);
		expect(sameCodePoints(planted, jsTrimCodePoints())).toBe(false);
	});

	it("is immutable, strict, parallel safe, with an empty search_path", () => {
		expect(header).toMatch(/\breturns text\b/);
		expect(header).toMatch(/\blanguage sql\b/);
		expect(header).toMatch(/\bimmutable\b/);
		expect(header).toMatch(/\bstrict\b/);
		expect(header).toMatch(/\bparallel safe\b/);
		expect(header).toContain("set search_path = ''");
		expect(header).not.toMatch(/security definer/i);
		expect(fnBody).toContain("pg_catalog.regexp_replace(");
	});

	it("is executable by authenticated and service_role only, the roles that write units", () => {
		expect(source).toContain(
			"revoke all on function public.js_trim(text) from public, anon;",
		);
		expect(source).toContain(
			"grant execute on function public.js_trim(text) to authenticated, service_role;",
		);
		expect(withoutComments(source)).not.toMatch(
			/grant[^;]*public\.js_trim\(text\)[^;]*\banon\b/i,
		);
	});

	it("records that a body change requires a reindex", () => {
		expect(source).toMatch(
			/comment on function public\.js_trim\(text\) is[\s\S]*?reindex index public\.units_property_unit_number_key/,
		);
	});
});

describe("migration *_js_trim_units_properties", () => {
	const sql = migration("_js_trim_units_properties.sql");
	const code = withoutComments(sql);
	const at = (needle: string): number => {
		const index = code.indexOf(needle);
		expect(index, needle).toBeGreaterThanOrEqual(0);
		return index;
	};

	it("rebuilds units_property_unit_number_key under its name on js_trim, without btrim", () => {
		expect(code).toContain("drop index public.units_property_unit_number_key;");
		expect(code).toMatch(
			/create unique index units_property_unit_number_key\s+on public\.units \(property_id, lower\(public\.js_trim\(unit_number\)\)\)\s+where status <> 'inactive';/,
		);
		expect(code).not.toContain("btrim(");
	});

	it("trims units.unit_number on insert and on unit_number updates", () => {
		expect(code).toContain(
			"new.unit_number := public.js_trim(new.unit_number);",
		);
		expect(code).toMatch(
			/create trigger normalize_unit_number\s+before insert or update of unit_number on public\.units\s+for each row\s+execute function public\.normalize_unit_number\(\);/,
		);
	});

	it("trims properties.name before the search vector is built", () => {
		expect(code).toContain("new.name := public.js_trim(new.name);");
		const trigger =
			/create trigger (\w+)\s+before insert or update of name on public\.properties\s+for each row\s+execute function public\.normalize_property_name\(\);/.exec(
				code,
			);
		expect(trigger).not.toBeNull();
		const name = trigger?.[1] ?? "";
		expect(name).toBe("normalize_property_name");
		expect(name < "properties_search_vector_trigger").toBe(true);
	});

	it("keeps the trim trigger functions invoker-rights and off the API", () => {
		for (const fn of ["normalize_unit_number", "normalize_property_name"]) {
			const definition = new RegExp(
				`function public\\.${fn}\\(\\)([\\s\\S]*?)as \\$\\$`,
			).exec(code);
			expect(definition, fn).not.toBeNull();
			expect(definition?.[1] ?? "").not.toMatch(/security definer/i);
			expect(definition?.[1] ?? "").toContain("set search_path = ''");
			expect(code).toContain(
				`revoke all on function public.${fn}() from public, anon, authenticated;`,
			);
		}
	});

	it("guards the backfill against merging units, then trims, then adds triggers and the index", () => {
		expect(code).toMatch(
			/if exists \(\s*select 1\s+from public\.units\s+where unit_number is not null\s+group by property_id, lower\(public\.js_trim\(unit_number\)\)\s+having count\(\*\) > 1\s*\) then\s+raise exception/,
		);
		const created = at("create function public.js_trim(");
		const granted = at(
			"grant execute on function public.js_trim(text) to authenticated, service_role;",
		);
		const guard = at("raise exception");
		const unitsBackfill = at(
			"update public.units\n   set unit_number = public.js_trim(unit_number)",
		);
		const propertiesBackfill = at(
			"update public.properties\n   set name = public.js_trim(name)",
		);
		const unitsTrigger = at("create trigger normalize_unit_number");
		const propertiesTrigger = at("create trigger normalize_property_name");
		const index = at("create unique index units_property_unit_number_key");
		expect(created).toBeLessThan(granted);
		expect(granted).toBeLessThan(guard);
		expect(guard).toBeLessThan(unitsBackfill);
		expect(unitsBackfill).toBeLessThan(propertiesBackfill);
		expect(propertiesBackfill).toBeLessThan(unitsTrigger);
		expect(propertiesBackfill).toBeLessThan(propertiesTrigger);
		expect(unitsTrigger).toBeLessThan(index);
	});

	it("keeps the lifecycle trigger function off the API", () => {
		expect(code).toContain(
			"revoke all on function public.log_lease_lifecycle_activity() from public, anon, authenticated;",
		);
	});

	it("is pure ASCII", () => {
		expect(sql).not.toMatch(/[^\t\n\x20-\x7e]/);
	});
});
