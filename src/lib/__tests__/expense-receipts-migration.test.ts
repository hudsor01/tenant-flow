/**
 * The expense-receipts migration (phase 66.4, EXP-04, D-18, C-6), read as
 * text against the production baselines captured in
 * `.planning/milestones/v10.0-phases/66.4-record-any-expense/prod-baseline/`.
 *
 * The four tenant-documents storage policies are rewritten in full (DROP +
 * CREATE), so a rewrite could silently drop an entity branch (Pitfall 8).
 * Each policy predicate in the migration, with the one expense branch removed
 * from the end of its OR group, must equal the production predicate after
 * whitespace normalisation, in exactly the clauses (USING / WITH CHECK)
 * production has. The two functions must equal their production bodies plus
 * exactly one expense branch, under an unchanged header (CREATE OR REPLACE
 * keeps the ACL; a DROP would reset it to EXECUTE TO PUBLIC). Planted
 * negatives prove the checks report each defect. The migration is found by
 * suffix, so renaming it to its production version keeps this test on it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const BASELINE = join(
	process.cwd(),
	".planning/milestones/v10.0-phases/66.4-record-any-expense/prod-baseline",
);
const SUFFIX = "_expense_receipts.sql";

const POLICY_NAMES = [
	"Owners upload tenant documents",
	"Owners view tenant documents",
	"Owners update tenant documents",
	"Owners delete tenant documents",
] as const;

/** The storage branch appended to each policy's OR group (normalised form). */
const POLICY_EXPENSE_BRANCH =
	"(((storage.foldername(name))[1] = 'expense'::text) AND ((storage.foldername(name))[2] IN (SELECT (expenses.id)::text AS id FROM expenses WHERE (expenses.owner_user_id = (SELECT auth.uid() AS uid)))))";

const CLEANUP_EXPENSE_BRANCH =
	"or (d.entity_type = 'expense' and not exists (select 1 from public.expenses e where e.id = d.entity_id))";

const OWNER_EXPENSE_BRANCH =
	"when 'expense' then (select e.owner_user_id from public.expenses e where e.id = nullif((storage.foldername(p_name))[2], '')::uuid)";

function readMigration(): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(SUFFIX));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

function readBaseline(file: string): string {
	return readFileSync(join(BASELINE, file), "utf8");
}

function withoutComments(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join("\n");
}

/** Collapse whitespace runs and drop whitespace just inside parentheses. */
function normalise(sql: string): string {
	return sql
		.replace(/\s+/g, " ")
		.replace(/\(\s+/g, "(")
		.replace(/\s+\)/g, ")")
		.trim();
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The text inside the parenthesis that opens at `open`, skipping
 * single-quoted literals. Throws when the parenthesis never closes.
 */
function balancedFrom(sql: string, open: number): string {
	let depth = 0;
	let inString = false;
	for (let i = open; i < sql.length; i++) {
		const ch = sql[i];
		if (inString) {
			if (ch === "'") inString = false;
			continue;
		}
		if (ch === "'") inString = true;
		else if (ch === "(") depth++;
		else if (ch === ")") {
			depth--;
			if (depth === 0) return sql.slice(open + 1, i);
		}
	}
	throw new Error(`unbalanced parenthesis at ${open}`);
}

interface PolicyText {
	/** `create policy "<name>" on ... to authenticated`, normalised, lowercased. */
	readonly header: string;
	readonly using: string | null;
	readonly withCheck: string | null;
}

/** The single `create policy "<name>"` statement in `sql`, split into its clauses. */
function policy(sql: string, name: string): PolicyText {
	const text = withoutComments(sql);
	const start = new RegExp(`create policy "${escapeRegExp(name)}"`, "gi");
	const hits = [...text.matchAll(start)];
	if (hits.length !== 1) {
		throw new Error(
			`expected one create policy "${name}", found ${hits.length}`,
		);
	}
	const from = hits[0]?.index ?? 0;
	const end = text.indexOf(";", from);
	const statement = text.slice(from, end === -1 ? text.length : end);
	const clause = (keyword: RegExp): { body: string; at: number } | null => {
		const match = keyword.exec(statement);
		if (!match) return null;
		const open = statement.indexOf("(", match.index + match[0].length - 1);
		return { body: normalise(balancedFrom(statement, open)), at: match.index };
	};
	const using = clause(/\busing\s*\(/i);
	const withCheck = clause(/\bwith\s+check\s*\(/i);
	const headerEnd = Math.min(
		using?.at ?? statement.length,
		withCheck?.at ?? statement.length,
	);
	return {
		header: normalise(statement.slice(0, headerEnd)).toLowerCase(),
		using: using?.body ?? null,
		withCheck: withCheck?.body ?? null,
	};
}

/**
 * Production's predicate with the expense branch appended to its OR group.
 * A tenant-documents predicate ends `... OR (<inspection branch>)))`: the last
 * `)` closes the predicate's outer parenthesis, the one before closes the OR
 * group, so the branch goes right before those two.
 */
function withExpenseBranch(baselinePredicate: string): string {
	if (!baselinePredicate.endsWith("))")) {
		throw new Error("baseline predicate does not end with its OR group");
	}
	return `${baselinePredicate.slice(0, -2)} OR ${POLICY_EXPENSE_BRANCH}))`;
}

/** Every defect between the migration's policy and production's, empty when exact. */
function policyProblems(
	migrationSql: string,
	baselineSql: string,
	name: string,
): string[] {
	const problems: string[] = [];
	const ours = policy(migrationSql, name);
	const prod = policy(baselineSql, name);
	if (ours.header !== prod.header) problems.push(`${name}: header differs`);
	for (const key of ["using", "withCheck"] as const) {
		const prodClause = prod[key];
		const ourClause = ours[key];
		if (prodClause === null) {
			if (ourClause !== null) problems.push(`${name}: unexpected ${key}`);
			continue;
		}
		if (ourClause === null) {
			problems.push(`${name}: missing ${key}`);
			continue;
		}
		if (ourClause !== normalise(withExpenseBranch(prodClause))) {
			problems.push(
				`${name}: ${key} is not production plus the expense branch`,
			);
		}
	}
	return problems;
}

interface FunctionText {
	readonly header: string;
	readonly body: string;
}

/** The one `create or replace function public.<name>(` in `sql`: header and $function$ body. */
function fn(sql: string, name: string): FunctionText {
	const text = withoutComments(sql);
	const start = new RegExp(
		`create or replace function public\\.${escapeRegExp(name)}\\(`,
		"gi",
	);
	const hits = [...text.matchAll(start)];
	if (hits.length !== 1) {
		throw new Error(
			`expected one create or replace of ${name}, found ${hits.length}`,
		);
	}
	const from = hits[0]?.index ?? 0;
	const open = text.indexOf("$function$", from);
	const close = text.indexOf("$function$", open + 1);
	if (open === -1 || close === -1)
		throw new Error(`${name}: no $function$ body`);
	return {
		header: normalise(text.slice(from, open)).toLowerCase(),
		body: normalise(text.slice(open + "$function$".length, close)),
	};
}

function functionProblems(
	migrationSql: string,
	baselineSql: string,
	name: string,
	expectedBody: (baselineBody: string) => string,
): string[] {
	const problems: string[] = [];
	const ours = fn(migrationSql, name);
	const prod = fn(baselineSql, name);
	if (ours.header !== prod.header) problems.push(`${name}: header differs`);
	if (ours.body !== normalise(expectedBody(prod.body))) {
		problems.push(`${name}: body is not production plus the expense branch`);
	}
	return problems;
}

/** cleanup_orphan_documents: the expense branch is the last OR term of the delete. */
function cleanupExpected(body: string): string {
	const tail = "); end;";
	if (!body.endsWith(tail)) throw new Error("cleanup baseline shape changed");
	return `${body.slice(0, -tail.length)}) ${CLEANUP_EXPENSE_BRANCH}; end;`;
}

/** storage_object_owner: the expense branch is the last `when` of the tenant-documents case. */
function ownerExpected(body: string): string {
	const tail = " else null end else null end;";
	if (!body.endsWith(tail))
		throw new Error("storage_object_owner baseline shape changed");
	return `${body.slice(0, -tail.length)} ${OWNER_EXPENSE_BRANCH}${tail}`;
}

describe("expense receipts migration", () => {
	const migrationSql = readMigration();
	const policiesSql = readBaseline("policies.sql");
	const cleanupSql = readBaseline("cleanup_orphan_documents.sql");
	const ownerSql = readBaseline("storage_object_owner.sql");

	it.each(POLICY_NAMES)("%s is production plus one expense branch", (name) => {
		expect(policyProblems(migrationSql, policiesSql, name)).toEqual([]);
	});

	it("drops each policy before re-creating it, inside one transaction", () => {
		const sql = withoutComments(migrationSql);
		for (const name of POLICY_NAMES) {
			const drop = sql.indexOf(
				`drop policy if exists "${name}" on storage.objects;`,
			);
			const create = sql.indexOf(`create policy "${name}"`);
			expect(drop, name).toBeGreaterThan(-1);
			expect(create, name).toBeGreaterThan(drop);
		}
		const begin = sql.search(/^begin;$/m);
		const commit = sql.search(/^commit;$/m);
		expect(begin).toBeGreaterThan(-1);
		expect(commit).toBeGreaterThan(begin);
		expect(sql.indexOf("drop policy")).toBeGreaterThan(begin);
		expect(sql.lastIndexOf("$function$;")).toBeLessThan(commit);
	});

	it("touches no other storage policy", () => {
		const created = [
			...withoutComments(migrationSql).matchAll(/create policy "([^"]+)"/gi),
		].map((m) => m[1]);
		expect(created.sort()).toEqual([...POLICY_NAMES].sort());
		expect(withoutComments(migrationSql)).not.toMatch(
			/objects_insert_requires_active_plan/,
		);
	});

	it("cleanup_orphan_documents is production plus one expense branch", () => {
		expect(
			functionProblems(
				migrationSql,
				cleanupSql,
				"cleanup_orphan_documents",
				cleanupExpected,
			),
		).toEqual([]);
	});

	it("storage_object_owner is production plus one expense branch", () => {
		expect(
			functionProblems(
				migrationSql,
				ownerSql,
				"storage_object_owner",
				ownerExpected,
			),
		).toEqual([]);
	});

	it("keeps both function signatures (no drop function)", () => {
		expect(migrationSql).not.toMatch(/drop\s+function/i);
	});

	it("names the expense entity in all six places", () => {
		const sql = withoutComments(migrationSql);
		// upload 1, view 1, update 2 (USING + WITH CHECK), delete 1, cleanup 1
		expect(sql.split("= 'expense'").length - 1).toBe(6);
		expect(sql.split("when 'expense' then").length - 1).toBe(1);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...migrationSql].filter(
			(ch) => (ch.codePointAt(0) ?? 0) > 0x7f,
		);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		const name = "Owners update tenant documents";

		/** Replace the first `from` in the named policy's statement, after `after`. */
		function plantInPolicy(after: RegExp, from: string, to: string): string {
			const start = migrationSql.indexOf(`create policy "${name}"`);
			const end = migrationSql.indexOf(";", start);
			const statement = migrationSql.slice(start, end);
			const at = statement.search(after);
			expect(at).toBeGreaterThan(-1);
			const tail = statement.slice(at);
			expect(tail).toContain(from);
			const planted = statement.slice(0, at) + tail.replace(from, to);
			return migrationSql.slice(0, start) + planted + migrationSql.slice(end);
		}

		it("a dropped production branch", () => {
			const planted = plantInPolicy(
				/using/i,
				"'tenant'::text",
				"'tenantx'::text",
			);
			expect(policyProblems(planted, policiesSql, name)).toEqual([
				`${name}: using is not production plus the expense branch`,
			]);
		});

		it("a missing expense branch in WITH CHECK only", () => {
			const planted = plantInPolicy(
				/with check/i,
				"'expense'::text",
				"'expensx'::text",
			);
			expect(policyProblems(planted, policiesSql, name)).toEqual([
				`${name}: withCheck is not production plus the expense branch`,
			]);
		});

		it("an expense branch outside the OR group", () => {
			const view = "Owners view tenant documents";
			const prod = policy(policiesSql, view);
			const planted = `create policy "${view}" on storage.objects as permissive for SELECT to authenticated
  using (${prod.using ?? ""} OR ${POLICY_EXPENSE_BRANCH});`;
			expect(policyProblems(planted, policiesSql, view)).toEqual([
				`${view}: using is not production plus the expense branch`,
			]);
		});

		it("a dropped USING clause", () => {
			const planted = migrationSql.replace(
				/(create policy "Owners update tenant documents"[^\n]*\n)\s*using/i,
				"$1  usingx",
			);
			expect(planted).not.toBe(migrationSql);
			expect(policyProblems(planted, policiesSql, name)).toContain(
				`${name}: missing using`,
			);
		});

		it("a function header change", () => {
			const planted = migrationSql.replace(
				/stable security definer/i,
				"volatile security definer",
			);
			expect(planted).not.toBe(migrationSql);
			expect(
				functionProblems(
					planted,
					ownerSql,
					"storage_object_owner",
					ownerExpected,
				),
			).toContain("storage_object_owner: header differs");
		});

		it("a dropped cleanup branch", () => {
			const planted = migrationSql.replace(
				"d.entity_type = 'lease'",
				"d.entity_type = 'leasex'",
			);
			expect(planted).not.toBe(migrationSql);
			expect(
				functionProblems(
					planted,
					cleanupSql,
					"cleanup_orphan_documents",
					cleanupExpected,
				),
			).toContain(
				"cleanup_orphan_documents: body is not production plus the expense branch",
			);
		});
	});
});
