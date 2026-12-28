/**
 * Phase 74. 20261228212107_harden_definer_functions.sql names pg_temp last in
 * the search_path of every function that runs as its owner, and makes the
 * owner guards refuse a caller with no user. `create or replace` resets both,
 * so a later migration copied from an older body would undo it without a word:
 * this reads every migration after it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const files = readdirSync(DIR)
	.filter((name) => /^\d{14}_.*\.sql$/.test(name))
	.sort();
// Found by suffix: the file takes production's timestamp on apply.
const HARDENING = files.find((name) =>
	name.endsWith("_harden_definer_functions.sql"),
);

/** The `create function` statements that run as their owner on an open path. */
function openPaths(sql: string): string[] {
	const code = sql.replace(/--[^\n]*/g, "");
	return code
		.split(/(?=\bcreate\s+(?:or\s+replace\s+)?function\b)/i)
		.filter((statement) => /^create\b/i.test(statement))
		.map((statement) => ({
			name: /function\s+([\w."]+)/i.exec(statement)?.[1] ?? "?",
			header: statement.split(/\bas\s+\$/i)[0] ?? "",
		}))
		.filter(({ header }) => /\bsecurity\s+definer\b/i.test(header))
		.filter(({ header }) => {
			const path = /\bset\s+search_path\s*(?:=|to)\s*([^\n]*)/i.exec(
				header,
			)?.[1];
			return !path || !(/^(?:''|"")/.test(path) || /\bpg_temp\b/.test(path));
		})
		.map(({ name }) => name);
}

/** Guards that let a caller with no user through: null is not true. */
function nullBlindGuards(sql: string): string[] {
	return (
		sql
			.replace(/--[^\n]*/g, "")
			.match(/(?:!=|<>)\s*\(\s*select\s+auth\.uid\(\)\s*\)[^\n]*\bthen\b/gi) ??
		[]
	);
}

describe("functions that run as their owner stay hardened (Phase 74)", () => {
	it("finds the hardening migration", () => {
		expect(HARDENING).toBeDefined();
	});

	const later = files.filter((name) => name > (HARDENING ?? ""));

	it("no later migration leaves a path open or a guard blind to null", () => {
		const broken = later.flatMap((name) => {
			const sql = readFileSync(`${DIR}/${name}`, "utf8");
			return [...openPaths(sql), ...nullBlindGuards(sql)].map(
				(what) => `${name}: ${what}`,
			);
		});
		expect(
			broken,
			"use `set search_path = ''` with schema-qualified names, or end the path with pg_temp; compare owners with `is distinct from`",
		).toEqual([]);
	});

	it("catches each mistake, and only those", () => {
		const fn = (path: string, guard = "") =>
			`create or replace function public.f(p uuid) returns void\nlanguage plpgsql\nsecurity definer\n${path}\nas $function$\nbegin\n${guard}\nend;\n$function$;`;
		expect(openPaths(fn("set search_path = public"))).toEqual(["public.f"]);
		expect(openPaths(fn("SET search_path TO 'public'"))).toEqual(["public.f"]);
		expect(openPaths(fn(""))).toEqual(["public.f"]);
		expect(openPaths(fn("set search_path = ''"))).toEqual([]);
		expect(openPaths(fn("set search_path = public, pg_temp"))).toEqual([]);
		expect(
			openPaths(fn("").replace("security definer", "security invoker")),
		).toEqual([]);
		expect(
			nullBlindGuards(fn("", "if p != (select auth.uid()) then")),
		).toHaveLength(1);
		expect(
			nullBlindGuards(fn("", "if p is distinct from (select auth.uid()) then")),
		).toEqual([]);
	});

	it("gives the service key to the functions the reports call, and no others", () => {
		const sql = readFileSync(`${DIR}/${HARDENING}`, "utf8");
		const excepted = [
			...(/c_service constant text\[\] := array\[([^\]]*)\]/
				.exec(sql)?.[1]
				?.matchAll(/'(\w+)'/g) ?? []),
		].map((match) => match[1]);
		const strict = [
			...(/c_signed_in constant text\[\] := array\[([^\]]*)\]/
				.exec(sql)?.[1]
				?.matchAll(/'(\w+)'/g) ?? []),
		].map((match) => match[1]);
		const called = new Set(
			["tax-year-reports", "financial-analytics-report"].flatMap((name) =>
				[
					...readFileSync(
						`supabase/functions/_shared/${name}.ts`,
						"utf8",
					).matchAll(/\bname: "(\w+)"/g),
				].map((match) => match[1]),
			),
		);
		expect(strict).toHaveLength(23);
		expect(strict.filter((name) => called.has(name))).toEqual([]);
		expect(excepted.filter((name) => !called.has(name))).toEqual([]);
		expect(excepted).toHaveLength(5);
	});
});
