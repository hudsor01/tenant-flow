/**
 * Campaign attribution on sign-up (pre-campaign fix list P0-4, migration
 * `<version>_signup_attribution.sql`).
 *
 * The SQL runs only in Postgres, so this reads it as text and pins the parts
 * that would do harm if they drifted:
 *   - the trigger function runs on every email sign-up, over metadata the
 *     browser wrote, so it must swallow every error and return NEW on every
 *     path: a hostile blob may cost the attribution row, never the sign-up;
 *   - the table holds ad click ids per account, so anon and authenticated
 *     keep no privilege and get no policy;
 *   - the trigger must fire after `ensure_public_user_trigger`, which makes
 *     the `public.users` row the table references, and Postgres orders the
 *     triggers of one event by name;
 *   - `anonymize_deleted_user` is production's body plus exactly one line,
 *     and the rollback puts production's body back.
 *
 * The file was executed on 2026-12-21 in PGlite (Postgres 16) against stub
 * `auth.users` / `public.users` tables: a full blob, 14 malformed or hostile
 * blobs, the caps, a missing `public.users` row, a CHECK failure and a table
 * broken under the function all left the sign-up standing; anon and
 * authenticated were refused (42501); the rollback restored
 * `anonymize_deleted_user` to production's md5(prosrc). It has not run
 * against production or a Supabase stack.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = "supabase/migrations";

/**
 * Found by name: the file takes production's timestamp when applied. The
 * whole name after the timestamp, so `_claim_signup_attribution.sql` is not
 * this migration.
 */
function migrationFile(dir: string, name: string): string {
	const matches = readdirSync(dir).filter(
		(file) => /^\d{14}_/.test(file) && file.slice(14) === name,
	);
	expect(matches).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8");
}

const sql = migrationFile(MIGRATIONS, "_signup_attribution.sql");
const rollback = migrationFile(
	join(MIGRATIONS, "rollbacks"),
	"_signup_attribution.rollback.sql",
);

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

const triggerFunction = code(
	between(
		sql,
		"create function public.record_signup_attribution()",
		"$function$;",
	),
);

const anonymize = (text: string) =>
	between(
		text,
		"CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)",
		"$function$;",
	);

const TOUCH_FIELDS = [
	["utm_source", 200],
	["utm_medium", 200],
	["utm_campaign", 200],
	["utm_term", 200],
	["utm_content", 200],
	["fbclid", 500],
	["landing_path", 200],
	["referrer_host", 200],
] as const;

describe("signup attribution migration: the trigger cannot abort a sign-up", () => {
	it("wraps the whole body in a handler that swallows every error, then returns NEW", () => {
		// declare ... begin  begin <everything> exception when others then null;
		// end;  return new;  end;
		expect(triggerFunction).toMatch(
			/\nbegin\n\tbegin\n[\s\S]+\n\texception when others then\n\t\tnull;\n\tend;\n\treturn new;\nend;\n\$function\$;$/,
		);
		// Nothing that can raise sits outside the handler: between the outer
		// `begin` and the inner one there is no statement at all.
		expect(triggerFunction).not.toMatch(/\nbegin\n(?!\tbegin\n)/);
	});

	it("returns NEW on every path and never raises", () => {
		const returns = triggerFunction.match(/\breturn\b[^;]*;/g) ?? [];
		expect(returns.length).toBeGreaterThanOrEqual(2);
		for (const statement of returns) expect(statement).toBe("return new;");
		expect(triggerFunction).not.toMatch(/\braise\b/i);
	});

	it("is SECURITY DEFINER with an empty search_path, and off the API", () => {
		expect(triggerFunction).toMatch(
			/returns trigger\nlanguage plpgsql\nsecurity definer\nset search_path = ''\n/,
		);
		expect(code(sql)).toContain(
			"revoke all on function public.record_signup_attribution() from public, anon, authenticated;",
		);
		expect(code(sql)).not.toMatch(
			/grant[^;]*on function public\.record_signup_attribution/i,
		);
	});

	it("reads only the attribution key, and only JSON strings, each cut to its cap", () => {
		expect(triggerFunction).toContain(
			"v_attribution := new.raw_user_meta_data -> 'attribution';",
		);
		for (const [field, cap] of TOUCH_FIELDS) {
			const clamp = between(
				triggerFunction,
				`case when jsonb_typeof(t.touch -> '${field}') = 'string' then`,
				`end as ${field}`,
			);
			expect(clamp, field).toMatch(
				new RegExp(
					`nullif\\(btrim\\(left\\(btrim\\(.+, v_blank\\), ${cap}\\), v_blank\\), ''\\)`,
				),
			);
		}
	});

	it("parses each timestamp in its own handler, from an ISO string only", () => {
		for (const touch of ["first", "last"]) {
			expect(triggerFunction).toMatch(
				new RegExp(
					`begin\\n\\t\\t\\tif jsonb_typeof\\(v_${touch} -> 'at'\\) = 'string'[\\s\\S]+?\\(v_${touch} ->> 'at'\\) ~ v_iso then\\n\\t\\t\\t\\tv_${touch}_at := \\(v_${touch} ->> 'at'\\)::timestamptz;[\\s\\S]+?exception when others then\\n\\t\\t\\tv_${touch}_at := null;\\n\\t\\tend;`,
				),
			);
		}
	});

	it("writes once, only with a public.users row, and only when a field is present", () => {
		expect(triggerFunction).toContain(
			"and exists (select 1 from public.users as u where u.id = new.id)",
		);
		expect(triggerFunction).toContain("on conflict (user_id) do nothing;");
		const present = between(triggerFunction, "\t\t\tand (\n", "\n\t\t\t)\n");
		const conditions = present
			.split("\n")
			.map((line) => line.trim().replace(/^or /, ""))
			.filter((line) => line.endsWith("is not null"));
		expect(conditions.sort()).toEqual(
			[
				...TOUCH_FIELDS.flatMap(([field]) => [
					`f.${field} is not null`,
					`l.${field} is not null`,
				]),
				"v_first_at is not null",
				"v_last_at is not null",
			].sort(),
		);
	});
});

describe("signup attribution migration: the table is service role only", () => {
	const table = code(
		between(sql, "create table public.signup_attribution (", "\n);"),
	);

	it("keys one row per account, deleted with the public.users row", () => {
		expect(table).toContain(
			"user_id uuid primary key references public.users (id) on delete cascade,",
		);
	});

	it("holds text with a length CHECK for every touch field, and no enum", () => {
		for (const touch of ["first", "last"]) {
			for (const [field, cap] of TOUCH_FIELDS) {
				const column = `${touch}_${field}`;
				expect(table).toContain(
					`\t${column} text\n\t\tconstraint signup_attribution_${column}_check check (char_length(${column}) <= ${cap}),`,
				);
			}
			expect(table).toContain(`\t${touch}_touch_at timestamptz,`);
		}
		expect(code(sql)).not.toMatch(/create type/i);
	});

	it("turns RLS on and takes every privilege back from anon and authenticated", () => {
		expect(code(sql)).toContain(
			"alter table public.signup_attribution enable row level security;",
		);
		expect(code(sql)).toContain(
			"revoke all on table public.signup_attribution from public, anon, authenticated;",
		);
		expect(code(sql)).not.toMatch(
			/grant[^;]*on (table )?public\.signup_attribution/i,
		);
	});

	it("has one policy, for service_role, and none for anon or authenticated", () => {
		const policies = code(sql).match(/create policy[^;]+;/g) ?? [];
		expect(policies).toHaveLength(1);
		expect(policies[0]).toMatch(
			/^create policy service_role_only on public\.signup_attribution\s+for all to service_role using \(true\) with check \(true\);$/,
		);
	});
});

describe("signup attribution migration: the trigger fires after the public.users row exists", () => {
	const triggers = [
		...code(sql).matchAll(
			/create trigger (\w+)\s+(after|before) (\w+) on auth\.users\s+for each row execute function public\.(\w+)\(\);/g,
		),
	];

	it("is one AFTER INSERT row trigger on auth.users", () => {
		expect(triggers).toHaveLength(1);
		expect(triggers[0]?.slice(1)).toEqual([
			"record_signup_attribution_trigger",
			"after",
			"insert",
			"record_signup_attribution",
		]);
		expect(code(sql).match(/create trigger/g)).toHaveLength(1);
	});

	it("has a name that sorts after ensure_public_user_trigger, as Postgres orders them", () => {
		const name = triggers[0]?.[1] ?? "";
		// Postgres compares trigger names bytewise (C collation), not by locale.
		expect(
			Buffer.compare(
				Buffer.from("ensure_public_user_trigger"),
				Buffer.from(name),
			),
		).toBe(-1);
		// The trigger it must follow is still the one the ledger creates.
		const ledger = readdirSync(MIGRATIONS)
			.filter((file) => file.endsWith(".sql"))
			.map((file) => readFileSync(join(MIGRATIONS, file), "utf8"))
			.join("\n");
		expect(ledger).toMatch(
			/CREATE TRIGGER ensure_public_user_trigger\s+AFTER INSERT ON auth\.users/,
		);
	});

	it("says why the name matters", () => {
		expect(sql.replace(/\s*\n-- /g, " ")).toContain(
			"Postgres fires the triggers of one event on one table in NAME order. Production's other AFTER INSERT trigger on auth.users is ensure_public_user_trigger, which creates the public.users row this table's foreign key needs; \"record_signup_attribution_trigger\" sorts after it",
		);
	});
});

describe("signup attribution migration: account deletion", () => {
	const ADDED =
		"  delete from public.signup_attribution where user_id = p_user_id;\n";

	it("adds exactly one line to production's anonymize_deleted_user", () => {
		const next = anonymize(sql);
		const production = anonymize(rollback);
		expect(next.split(ADDED)).toHaveLength(2);
		expect(next.replace(ADDED, "")).toBe(production);
		expect(production).not.toContain("signup_attribution");
	});

	it("keeps its grants and restates its comment", () => {
		expect(code(sql)).toContain(
			"revoke all on function public.anonymize_deleted_user(uuid) from public, anon, authenticated;",
		);
		expect(code(sql)).toContain(
			"grant execute on function public.anonymize_deleted_user(uuid) to service_role;",
		);
		expect(code(sql)).toContain(
			"comment on function public.anonymize_deleted_user(uuid) is\n\t'GDPR Article 17: anonymizes all PII for a deleted user while preserving financial records. Owner deletion is blocked if active leases or pending payments exist. Called by process_account_deletions cron after 30-day grace period.';",
		);
	});

	it("rolls back function first, then trigger, function and table", () => {
		const steps = code(rollback);
		const order = [
			"CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)",
			"drop trigger if exists record_signup_attribution_trigger on auth.users;",
			"drop function if exists public.record_signup_attribution();",
			"drop table if exists public.signup_attribution;",
		].map((statement) => steps.indexOf(statement));
		expect(order.every((index) => index > -1)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});
});
