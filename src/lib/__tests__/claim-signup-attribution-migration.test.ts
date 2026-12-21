/**
 * Campaign attribution for Google sign-ups (pre-campaign fix list P0-4
 * follow-up, migration `<version>_claim_signup_attribution.sql`).
 *
 * The SQL runs only in Postgres, so this reads it as text and pins the parts
 * that would do harm if they drifted:
 *   - `claim_signup_attribution` is the one function here a signed-in owner
 *     can call, so it is revoked from everyone, granted to authenticated
 *     alone, takes its account from `(select auth.uid())` and nothing else,
 *     and answers false, never an error, outside its bounds;
 *   - `write_signup_attribution` trusts the account id it is given, so no
 *     client role may execute it;
 *   - the moved body is the trigger's own, with only the blob, the account
 *     and the return value changed;
 *   - the trigger function still swallows every error and returns NEW, so
 *     it still cannot abort a sign-up.
 *
 * Both files were executed on 2026-12-21 in PGlite (Postgres 16) against
 * stub `auth.users` / `public.users` tables, after
 * `<version>_signup_attribution.sql`: 16 sign-up blobs (well-formed,
 * malformed and hostile) and a sign-up with no `public.users` row left the
 * same rows and the same accounts with and without this migration; a claim
 * wrote the row the trigger writes for the same blob; a second claim, an
 * account 61 minutes old, no uid, an unknown uid, 8001 bytes, six malformed
 * blobs, a missing `public.users` row, an account that has a row and a table
 * broken under the function all answered false without an error; anon was
 * refused the claim and authenticated the writer and the trigger function
 * (42501); a blob holding U+0000 never reached the function (Postgres's
 * jsonb cast refuses it, 22P05, as for any RPC); the rollback restored the trigger function's md5(prosrc), comment
 * and ACL and dropped both functions. It has not run against production or
 * a Supabase stack.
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

const sql = migrationFile(MIGRATIONS, "_claim_signup_attribution.sql");
const rollback = migrationFile(
	join(MIGRATIONS, "rollbacks"),
	"_claim_signup_attribution.rollback.sql",
);
const original = migrationFile(MIGRATIONS, "_signup_attribution.sql");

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

const functionText = (text: string, header: string) =>
	code(between(text, header, "$function$;"));

const claim = functionText(
	sql,
	"create function public.claim_signup_attribution(p_attribution jsonb)",
);
const writer = functionText(
	sql,
	"create function public.write_signup_attribution(p_user_id uuid, p_attribution jsonb)",
);
const trigger = functionText(
	sql,
	"create or replace function public.record_signup_attribution()",
);
const originalTrigger = functionText(
	original,
	"create function public.record_signup_attribution()",
);

/** Every GRANT statement in the migration's code. */
const grants = code(sql).match(/^grant\b[^;]*;/gim) ?? [];

describe("claim_signup_attribution: the one function a signed-in owner can call", () => {
	it("is revoked from public, anon and authenticated, then granted to authenticated alone", () => {
		const revoke =
			"revoke all on function public.claim_signup_attribution(jsonb) from public, anon, authenticated;";
		const grant =
			"grant execute on function public.claim_signup_attribution(jsonb) to authenticated;";
		const statements = code(sql);
		expect(statements.split(revoke)).toHaveLength(2);
		expect(statements.indexOf(grant)).toBeGreaterThan(
			statements.indexOf(revoke),
		);
		// The only grant in the file: nothing reaches anon, and nothing else is
		// granted to anyone.
		expect(grants).toEqual([grant]);
	});

	it("is SECURITY DEFINER with an empty search_path", () => {
		expect(claim).toMatch(
			/returns boolean\nlanguage plpgsql\nsecurity definer\nset search_path = ''\n/,
		);
	});

	it("takes its account from (select auth.uid()) and has no account argument", () => {
		expect(claim).toContain("v_user_id := (select auth.uid());");
		expect(claim.match(/auth\.uid\(\)/g)).toHaveLength(1);
		expect(claim).toContain(
			"create function public.claim_signup_attribution(p_attribution jsonb)\n",
		);
		expect(claim).not.toMatch(/p_user_id/);
		// Every write and read below is keyed by that id.
		expect(claim).toContain("where u.id = v_user_id;");
		expect(claim).toContain(
			"select 1 from public.signup_attribution as a where a.user_id = v_user_id",
		);
		expect(claim).toContain(
			"return public.write_signup_attribution(v_user_id, p_attribution);",
		);
	});

	it("answers false with no uid, over 8000 bytes, past the first hour, and when a row exists, in that order before the write", () => {
		const steps = [
			"if v_user_id is null then\n\t\t\treturn false;",
			"if p_attribution is null or octet_length(p_attribution::text) > 8000 then\n\t\t\treturn false;",
			"if v_created_at is null or v_created_at < now() - interval '1 hour' then\n\t\t\treturn false;",
			"if exists (\n\t\t\tselect 1 from public.signup_attribution as a where a.user_id = v_user_id\n\t\t) then\n\t\t\treturn false;",
			"return public.write_signup_attribution(v_user_id, p_attribution);",
		].map((step) => claim.indexOf(step));
		expect(steps.every((index) => index > -1)).toBe(true);
		expect(steps).toEqual([...steps].sort((a, b) => a - b));
		expect(claim).toContain(
			"select u.created_at into v_created_at\n\t\tfrom auth.users as u\n\t\twhere u.id = v_user_id;",
		);
	});

	it("never raises: every statement sits inside a handler that answers false", () => {
		expect(claim).toMatch(
			/\nbegin\n\tbegin\n[\s\S]+\n\texception when others then\n\t\treturn false;\n\tend;\nend;\n\$function\$;$/,
		);
		expect(claim).not.toMatch(/\nbegin\n(?!\tbegin\n)/);
		// No initializer in the declarations, which run outside the handler.
		expect(between(claim, "declare\n", "\nbegin\n")).not.toMatch(/:=|default/i);
		expect(claim).not.toMatch(/\braise\b/i);
	});
});

describe("write_signup_attribution: internal, and the trigger's own logic", () => {
	it("is SECURITY DEFINER with an empty search_path, revoked, and granted to no one", () => {
		expect(writer).toMatch(
			/returns boolean\nlanguage plpgsql\nsecurity definer\nset search_path = ''\n/,
		);
		expect(code(sql)).toContain(
			"revoke all on function public.write_signup_attribution(uuid, jsonb) from public, anon, authenticated;",
		);
		expect(code(sql)).not.toMatch(
			/grant[^;]*on function public\.write_signup_attribution/i,
		);
	});

	it("is the trigger's body with only the blob, the account and the return value changed", () => {
		// The trigger's body as 20261221075836 wrote it: its handler's content,
		// one tab shallower, with the three changes applied.
		const moved = between(
			originalTrigger,
			"\nbegin\n\tbegin\n",
			"\n\texception when others then\n\t\tnull;",
		)
			.slice("\nbegin\n\tbegin\n".length)
			.replace(/\n\texception when others then\n\t\tnull;$/, "")
			.split("\n")
			.map((line) => line.replace(/^\t/, ""))
			.join("\n")
			.replace(
				"v_attribution := new.raw_user_meta_data -> 'attribution';\n\tif v_attribution is null or jsonb_typeof(v_attribution) <> 'object' then\n\t\treturn new;\n\tend if;",
				"if p_attribution is null or jsonb_typeof(p_attribution) <> 'object' then\n\t\treturn false;\n\tend if;",
			)
			.replaceAll("v_attribution -> ", "p_attribution -> ")
			.replaceAll("new.id", "p_user_id")
			.replace(
				"on conflict (user_id) do nothing;",
				"on conflict (user_id) do nothing;\n\tget diagnostics v_rows = row_count;\n\treturn v_rows > 0;",
			);
		expect(moved).not.toMatch(/\bnew\b|v_attribution/);
		const body = between(writer, "\nbegin\n", "\nend;\n$function$;")
			.slice("\nbegin\n".length)
			.replace(/\nend;\n\$function\$;$/, "");
		expect(body).toBe(moved);
		// And the declarations: the blob's variable gone, the row count added.
		const declarations = (text: string) =>
			between(text, "declare\n", "\nbegin\n");
		expect(declarations(writer)).toBe(
			declarations(originalTrigger).replace(
				"\tv_attribution jsonb;\n",
				"\tv_rows integer;\n",
			),
		);
	});

	it("still writes only with a public.users row, once", () => {
		expect(writer).toContain(
			"and exists (select 1 from public.users as u where u.id = p_user_id)",
		);
		expect(writer).toContain("on conflict (user_id) do nothing;");
	});
});

describe("record_signup_attribution still cannot abort a sign-up", () => {
	it("hands the sign-up's attribution to the writer inside the swallowing handler, then returns NEW", () => {
		expect(trigger.replace(/\s+/g, " ")).toBe(
			"create or replace function public.record_signup_attribution() returns trigger language plpgsql security definer set search_path = '' as $function$ begin begin perform public.write_signup_attribution( new.id, new.raw_user_meta_data -> 'attribution' ); exception when others then null; end; return new; end; $function$;",
		);
	});

	it("keeps the handler around everything, and returns NEW on its only return", () => {
		expect(trigger).toMatch(
			/\nbegin\n\tbegin\n[\s\S]+\n\texception when others then\n\t\tnull;\n\tend;\n\treturn new;\nend;\n\$function\$;$/,
		);
		expect(trigger.match(/\breturn\b[^;]*;/g)).toEqual(["return new;"]);
		expect(trigger).not.toMatch(/\braise\b/i);
	});

	it("stays off the API, and the trigger itself is not touched", () => {
		expect(code(sql)).toContain(
			"revoke all on function public.record_signup_attribution() from public, anon, authenticated;",
		);
		expect(code(sql)).not.toMatch(/\b(create|drop) trigger\b/i);
		expect(code(sql)).not.toMatch(/\b(create|alter|drop) table\b/i);
	});
});

describe("the rollback puts 20261221075836's trigger function back, then drops the two functions", () => {
	it("restores the trigger function's body verbatim, before the drops", () => {
		const restored = functionText(
			rollback,
			"create or replace function public.record_signup_attribution()",
		);
		expect(restored).toBe(
			originalTrigger.replace(
				"create function public.record_signup_attribution()",
				"create or replace function public.record_signup_attribution()",
			),
		);
		const steps = code(rollback);
		const order = [
			"create or replace function public.record_signup_attribution()",
			"drop function if exists public.claim_signup_attribution(jsonb);",
			"drop function if exists public.write_signup_attribution(uuid, jsonb);",
		].map((statement) => steps.indexOf(statement));
		expect(order.every((index) => index > -1)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(steps).not.toMatch(/drop (table|trigger)/i);
	});
});
