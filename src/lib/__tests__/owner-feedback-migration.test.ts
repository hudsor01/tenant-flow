/**
 * Owner feedback (pre-campaign fix list P0-5, migration
 * `<version>_owner_feedback.sql`).
 *
 * The SQL runs only in Postgres, so this reads it as text and pins the parts
 * that would do harm if they drifted:
 *   - the table holds free text owners wrote, beside their account, so anon
 *     and authenticated keep no privilege and get no policy;
 *   - the admin reader is SECURITY DEFINER over that table and over
 *     `signup_attribution`, so it must refuse everyone `is_admin()` does not
 *     answer true for, before it reads, and only `authenticated` may call it;
 *   - `anonymize_deleted_user` is the body the signup-attribution migration
 *     created (production's) plus exactly one line, and the rollback puts
 *     that body back.
 *
 * The file was executed on 2026-12-21 in PGlite (Postgres 17.5) against stub
 * `public.users`, `public.signup_attribution` and `is_admin()`: the CHECKs
 * refused an empty row, a rating of 0 or 6 and a 2001-character answer; an
 * admin read every row with its account and campaign; an owner, anon and the
 * service role were refused by the function (42501), and an owner and anon
 * by the table; anonymizing an account deleted its rows and no other's; the
 * rollback restored `anonymize_deleted_user` to md5(prosrc)
 * 65817de1c9274859f55df0da22afb0ef. It has not run against production or a
 * Supabase stack.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = "supabase/migrations";

/** Found by name: the file takes production's timestamp when applied. */
function migrationFile(dir: string, name: string): string {
	const matches = readdirSync(dir).filter(
		(file) => /^\d{14}_/.test(file) && file.slice(14) === name,
	);
	expect(matches).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8");
}

const sql = migrationFile(MIGRATIONS, "_owner_feedback.sql");
const rollback = migrationFile(
	join(MIGRATIONS, "rollbacks"),
	"_owner_feedback.rollback.sql",
);
const attribution = migrationFile(MIGRATIONS, "_signup_attribution.sql");

/** SQL with its `--` comment lines removed, so prose cannot satisfy a pin. */
const code = (text: string) =>
	text
		.split("\n")
		.filter((line) => !/^\s*--/.test(line))
		.join("\n");

function between(text: string, from: string, to: string): string {
	const start = text.indexOf(from);
	const end = text.indexOf(to, start + from.length);
	expect(start, from).toBeGreaterThan(-1);
	expect(end, to).toBeGreaterThan(start);
	return text.slice(start, end + to.length);
}

const anonymize = (text: string) =>
	between(
		text,
		"CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)",
		"$function$;",
	);

const reader = code(
	between(
		sql,
		"create function public.get_admin_owner_feedback(",
		"$function$;",
	),
);

const SIGNATURE = "public.get_admin_owner_feedback(integer, integer)";

describe("owner feedback migration: the table is service role only", () => {
	const table = code(
		between(sql, "create table public.owner_feedback (", "\n);"),
	);

	it("keys each row to an account, deleted with the public.users row", () => {
		expect(table).toContain("id uuid primary key default gen_random_uuid(),");
		expect(table).toContain(
			"owner_user_id uuid not null references public.users (id) on delete cascade,",
		);
		expect(table).toContain("created_at timestamptz not null default now(),");
	});

	it("caps each answer at 2000 characters and the rating at 1 to 5, with no enum", () => {
		for (const column of ["liked", "disliked", "wanted"]) {
			expect(table).toContain(
				`\t${column} text\n\t\tconstraint owner_feedback_${column}_check check (char_length(${column}) <= 2000),`,
			);
		}
		expect(table).toContain(
			"\trating smallint\n\t\tconstraint owner_feedback_rating_check check (rating between 1 and 5),",
		);
		expect(code(sql)).not.toMatch(/create type/i);
	});

	it("refuses a row with no answer and no rating", () => {
		expect(table).toContain(
			"constraint owner_feedback_not_empty_check check (\n\t\tliked is not null\n\t\tor disliked is not null\n\t\tor wanted is not null\n\t\tor rating is not null\n\t)",
		);
	});

	it("indexes the newest-first read", () => {
		expect(code(sql)).toContain(
			"create index owner_feedback_created_at_idx\n\ton public.owner_feedback (created_at desc);",
		);
	});

	it("turns RLS on and takes every privilege back from anon and authenticated", () => {
		expect(code(sql)).toContain(
			"alter table public.owner_feedback enable row level security;",
		);
		expect(code(sql)).toContain(
			"revoke all on table public.owner_feedback from public, anon, authenticated;",
		);
		expect(code(sql)).not.toMatch(
			/grant[^;]*on (table )?public\.owner_feedback/i,
		);
	});

	it("has one policy, for service_role, and none for anon or authenticated", () => {
		const policies = code(sql).match(/create policy[^;]+;/g) ?? [];
		expect(policies).toHaveLength(1);
		expect(policies[0]).toMatch(
			/^create policy service_role_only on public\.owner_feedback\s+for all to service_role using \(true\) with check \(true\);$/,
		);
	});
});

describe("owner feedback migration: the admin reader", () => {
	it("is SECURITY DEFINER with an empty search_path", () => {
		expect(reader).toMatch(
			/\nlanguage plpgsql\nstable\nsecurity definer\nset search_path = ''\nas \$function\$\n/,
		);
	});

	it("refuses everyone is_admin() does not answer true for, before it reads anything", () => {
		// The body's first statement, so no read can come before it.
		expect(reader).toMatch(
			/as \$function\$\nbegin\n\tif \(select public\.is_admin\(\)\) is not true then\n\t\traise exception 'unauthorized' using errcode = '42501';\n\tend if;\n/,
		);
		expect(reader.indexOf("public.is_admin()")).toBeLessThan(
			reader.indexOf("return query"),
		);
		expect(reader.match(/\bis_admin\b/g)).toHaveLength(1);
		expect(reader.match(/\breturn query\b/g)).toHaveLength(1);
	});

	it("is granted to authenticated only", () => {
		expect(code(sql)).toContain(
			`revoke all on function ${SIGNATURE} from public, anon, authenticated;`,
		);
		const grants =
			code(sql).match(
				/grant[^;]*on function public\.get_admin_owner_feedback[^;]*;/g,
			) ?? [];
		expect(grants).toEqual([
			`grant execute on function ${SIGNATURE} to authenticated;`,
		]);
		// The revoke comes first, so the grant is what stands.
		expect(
			code(sql).indexOf(`revoke all on function ${SIGNATURE}`),
		).toBeLessThan(code(sql).indexOf(`grant execute on function ${SIGNATURE}`));
	});

	it("clamps the page to 1..200 rows and the offset to zero or more", () => {
		expect(reader).toContain(
			"limit greatest(1, least(coalesce(p_limit, 100), 200))",
		);
		expect(reader).toContain("offset greatest(coalesce(p_offset, 0), 0);");
		expect(reader).toContain(
			"p_limit integer default 100,\n\tp_offset integer default 0\n",
		);
	});

	it("returns the row, the account, its first campaign touch and the total, newest first", () => {
		const returns = between(reader, "returns table (", "\n)");
		const columns = returns
			.split("\n")
			.slice(1, -1)
			.map((line) => line.trim().replace(/,$/, ""));
		expect(columns).toEqual([
			"id uuid",
			"owner_user_id uuid",
			"liked text",
			"disliked text",
			"wanted text",
			"rating smallint",
			"created_at timestamptz",
			"owner_email text",
			"owner_full_name text",
			"subscription_status text",
			"subscription_plan text",
			"trial_ends_at timestamptz",
			"signed_up_at timestamptz",
			"first_utm_campaign text",
			"first_utm_term text",
			"first_utm_content text",
			"first_utm_source text",
			"total_count bigint",
		]);
		expect(reader).toContain(
			"from public.owner_feedback as f\n\tjoin public.users as u on u.id = f.owner_user_id\n\tleft join public.signup_attribution as a on a.user_id = f.owner_user_id\n\torder by f.created_at desc, f.id desc\n",
		);
		expect(reader).toContain("count(*) over ()");
	});

	it("qualifies every selected column, as the RETURNS TABLE names are variables in the body", () => {
		const select = between(
			reader,
			"\tselect\n",
			"\tfrom public.owner_feedback",
		);
		const selected = select
			.split("\n")
			.slice(1, -1)
			.map((line) => line.trim().replace(/,$/, ""));
		expect(selected).toHaveLength(18);
		for (const expression of selected) {
			expect(expression).toMatch(
				/^(?:[fua]\.\w+(?:::\w+)?|count\(\*\) over \(\))$/,
			);
		}
	});
});

describe("owner feedback migration: account deletion", () => {
	const ADDED =
		"  delete from public.owner_feedback where owner_user_id = p_user_id;\n";
	const AFTER =
		"  delete from public.signup_attribution where user_id = p_user_id;\n";

	it("adds exactly one line to the body the signup-attribution migration created", () => {
		const next = anonymize(sql);
		const production = anonymize(attribution);
		expect(next.split(ADDED)).toHaveLength(2);
		expect(next.replace(ADDED, "")).toBe(production);
		expect(production).not.toContain("owner_feedback");
		// Right after the signup_attribution delete.
		expect(next).toContain(`${AFTER}${ADDED}`);
	});

	it("keeps its grants and restates its comment, as that migration states them", () => {
		// Everything after the function's closing delimiter.
		const tail = (text: string) => {
			const body = anonymize(text);
			return text.slice(text.indexOf(body) + body.length);
		};
		expect(code(tail(sql))).toBe(code(tail(attribution)));
		expect(code(sql)).toContain(
			"revoke all on function public.anonymize_deleted_user(uuid) from public, anon, authenticated;",
		);
		expect(code(sql)).toContain(
			"grant execute on function public.anonymize_deleted_user(uuid) to service_role;",
		);
	});

	it("rolls back to that body first, then drops the reader and the table", () => {
		expect(anonymize(rollback)).toBe(anonymize(attribution));
		const steps = code(rollback);
		const order = [
			"CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)",
			"drop function if exists public.get_admin_owner_feedback(integer, integer);",
			"drop table if exists public.owner_feedback;",
		].map((statement) => steps.indexOf(statement));
		expect(order.every((index) => index > -1)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});

	it("is the ledger's newest anonymize_deleted_user", () => {
		const newest = readdirSync(MIGRATIONS)
			.filter((file) => file.endsWith(".sql"))
			.sort()
			.reverse()
			.find((file) =>
				/create\s+or\s+replace\s+function\s+public\.anonymize_deleted_user\s*\(/i.test(
					readFileSync(join(MIGRATIONS, file), "utf8"),
				),
			);
		expect(newest).toMatch(/^\d{14}_owner_feedback\.sql$/);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		// Printable ASCII, tabs and line feeds only.
		expect(sql).toMatch(/^[\t\n\x20-\x7e]*$/);
		expect(rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
