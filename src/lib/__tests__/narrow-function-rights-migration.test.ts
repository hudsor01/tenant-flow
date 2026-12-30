/**
 * _narrow_function_rights (Supabase Security Advisor, 2026-12-30) makes 22
 * reading functions run as their caller and closes 23 unused ones to signed-in
 * users. `create or replace` puts SECURITY back to what the new statement
 * says, and a dropped and created function gets EXECUTE for everyone, so a
 * later migration copied from an older body would undo it without a word: this
 * reads every migration after it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const files = readdirSync(DIR)
	.filter((name) => /^\d{14}_.*\.sql$/.test(name))
	.sort();
// Found by suffix: the file takes production's timestamp on apply.
const FILE = files.find((name) => name.endsWith("_narrow_function_rights.sql"));

const code = (sql: string) => sql.replace(/--[^\n]*/g, "");
const names = (sql: string) =>
	[...sql.matchAll(/public\.(\w+)\(/g)].map((match) => match[1] ?? "");

const sql = code(readFileSync(`${DIR}/${FILE}`, "utf8"));
const closed = names(
	/revoke execute on function([\s\S]*?)from public, anon, authenticated;/.exec(
		sql,
	)?.[1] ?? "",
);
const asCaller = [
	...sql.matchAll(/alter function public\.(\w+)\([^;]*security invoker;/g),
].map((match) => match[1] ?? "");
const helpers = names(
	/grant execute on function([\s\S]*?)to authenticated, service_role;/.exec(
		sql,
	)?.[1] ?? "",
);

/** What a later migration's SQL undoes. */
function undoes(later: string): string[] {
	const text = code(later);
	const created = text
		.split(/(?=\bcreate\s+(?:or\s+replace\s+)?function\b)/i)
		.filter((statement) => /^create\b/i.test(statement))
		.map((statement) => ({
			name:
				/function\s+(?:public\.)?"?(\w+)/i
					.exec(statement)?.[1]
					?.toLowerCase() ?? "",
			header: statement.split(/\bas\s+\$/i)[0] ?? "",
		}));
	return [
		...created
			.filter(
				({ name, header }) =>
					[...asCaller, ...helpers].includes(name) &&
					/\bsecurity\s+definer\b/i.test(header),
			)
			.map(({ name }) => `${name} runs as its owner again`),
		...[
			...text.matchAll(
				/alter\s+function\s+(?:public\.)?(\w+)\([^;]*security\s+definer/gi,
			),
		]
			.map((match) => match[1] ?? "")
			.filter((name) => asCaller.includes(name))
			.map((name) => `${name} runs as its owner again`),
		...[
			...text.matchAll(
				/grant\s+(?:execute|all)[^;]*?on\s+function([^;]*?)\bto\b([^;]*);/gi,
			),
		]
			.filter((match) =>
				/\b(?:authenticated|anon|public)\b/i.test(match[2] ?? ""),
			)
			.flatMap((match) => names(match[1] ?? ""))
			.filter((name) => closed.includes(name))
			.map((name) => `${name} is open to signed-in users again`),
	];
}

describe("function rights stay narrow", () => {
	it("reads the migration's three lists", () => {
		expect(FILE).toBeDefined();
		expect(closed).toHaveLength(23);
		expect(asCaller).toHaveLength(22);
		expect(helpers).toHaveLength(9);
		expect(new Set([...closed, ...asCaller, ...helpers]).size).toBe(54);
	});

	it("no later migration undoes it", () => {
		const broken = files
			.filter((name) => name > (FILE ?? ""))
			.flatMap((name) =>
				undoes(readFileSync(`${DIR}/${name}`, "utf8")).map(
					(what) => `${name}: ${what}`,
				),
			);
		expect(broken).toEqual([]);
	});

	it("the rollback puts back every function it changed", () => {
		const rollback = readFileSync(
			`${DIR}/rollbacks/${FILE?.replace(/\.sql$/, ".rollback.sql")}`,
			"utf8",
		);
		expect(undoes(rollback).sort()).toEqual(
			[
				...asCaller.map((name) => `${name} runs as its owner again`),
				...closed.map((name) => `${name} is open to signed-in users again`),
			].sort(),
		);
	});

	it("catches each way back, and only those", () => {
		const fn = (name: string, rights: string) =>
			`create or replace function public.${name}(p uuid) returns void\nlanguage sql\n${rights}\nas $$ select 1 $$;`;
		expect(undoes(fn("get_rent_roll", "security definer"))).toEqual([
			"get_rent_roll runs as its owner again",
		]);
		expect(undoes(fn("owner_local_day", "security definer"))).toHaveLength(1);
		expect(undoes(fn("get_rent_roll", "stable"))).toEqual([]);
		expect(undoes(fn("is_admin", "security definer"))).toEqual([]);
		expect(
			undoes(
				"grant execute on function public.get_user_profile(uuid) to authenticated;",
			),
		).toEqual(["get_user_profile is open to signed-in users again"]);
		expect(
			undoes(
				"grant execute on function public.get_user_profile(uuid) to service_role;",
			),
		).toEqual([]);
	});
});
