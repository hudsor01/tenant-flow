/**
 * The database titles a lease lifecycle change as the app reads it (FIX-02).
 *
 * log_lease_lifecycle_activity() (migration *_lease_lifecycle_activity) writes
 * each change's title into an activity row, and leaseQueries.history reads the
 * rows back with `.in("title", LEASE_LIFECYCLE_TITLES)`. A title on one side
 * only would either never be read or be rejected by the mapper, and the
 * timeline would lose that change. The file is found by name, not version, so
 * renaming the migration to its production version keeps this test pointed at
 * it.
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

/**
 * The newest migration that (re)defines the trigger function: that body is
 * the live one (20261201125304 replaced 20261201004013's trim).
 */
function latestDefinition(): string {
	const files = readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort()
		.filter((f) =>
			DEFINES_TRIGGER_FUNCTION.test(readFileSync(join(MIGRATIONS, f), "utf8")),
		);
	expect(files.length).toBeGreaterThan(0);
	return readFileSync(join(MIGRATIONS, files.at(-1) ?? ""), "utf8");
}

describe("log_lease_lifecycle_activity", () => {
	const sql = migration("_lease_lifecycle_activity.sql");
	const body = withoutComments(
		/function public\.log_lease_lifecycle_activity\(\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/.exec(
			latestDefinition(),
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

	it("trims exactly the code points String.prototype.trim trims", () => {
		const match =
			/v_unit := nullif\(regexp_replace\(v_unit, '\^\[([^\]]+)\]\+\|/.exec(
				body,
			);
		expect(match).not.toBeNull();
		const sqlSet = classCodePoints(match?.[1] ?? "");
		const jsSet = new Set<number>();
		for (let c = 0; c <= 0xffff; c += 1) {
			if (c >= 0xd800 && c <= 0xdfff) continue;
			if (String.fromCodePoint(c).trim() === "") jsSet.add(c);
		}
		expect([...sqlSet].sort((a, b) => a - b)).toEqual(
			[...jsSet].sort((a, b) => a - b),
		);
	});

	it("trims the property and unit as String.prototype.trim does, never btrim", () => {
		const jsWhitespace =
			"[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]";
		expect(body).not.toContain("btrim(");
		for (const column of ["v_property", "v_unit"]) {
			expect(body).toContain(
				`${column} := nullif(regexp_replace(${column}, '^${jsWhitespace}+|${jsWhitespace}+$', '', 'g'), '');`,
			);
		}
	});

	it("drops the orphan signature logger", () => {
		expect(sql).toContain(
			"drop function if exists public.log_lease_signature_activity();",
		);
	});
});
