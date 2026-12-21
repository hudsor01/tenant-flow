/**
 * The CSV lease import's status and grace period (owner's pre-campaign fix
 * list P1-9, migration `<version>_lease_import_status_and_grace.sql`).
 *
 * The SQL runs only in Postgres, so this reads it as text and pins the parts
 * that would do harm if they drifted:
 *   - the function is dropped and created, never replaced: a second overload
 *     beside the nine-argument one breaks every import (PostgREST cannot
 *     choose between them);
 *   - the drop takes the ACL with it, so the migration revokes from public,
 *     anon and authenticated and grants authenticated alone, as production
 *     had it;
 *   - the body is production's (md5 of the text between the dollar-quote
 *     markers, as `md5(prosrc)` reads it) with three clauses changed: the
 *     status check, the grace period check and the insert;
 *   - the rollback puts production's body back, byte for byte.
 *
 * Neither file has been executed: no Postgres was available where they were
 * written (2026-12-21). The body pins below are text pins, not behaviour.
 */

import { createHash } from "node:crypto";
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

const sql = migrationFile(MIGRATIONS, "_lease_import_status_and_grace.sql");
const rollback = migrationFile(
	join(MIGRATIONS, "rollbacks"),
	"_lease_import_status_and_grace.rollback.sql",
);
const previous = migrationFile(MIGRATIONS, "_month_to_month_leases.sql");

/** Production's md5(prosrc) for the nine-argument function, read 2026-12-21. */
const PRODUCTION_MD5 = "347053857d6b4abf5f41a72f96b61f08";
/** md5(prosrc) of the body this migration creates. */
const MIGRATED_MD5 = "54e7434ab65f887534078208bc3a4f91";

const OLD_SIGNATURE =
	"uuid, uuid, date, date, numeric, numeric, integer, text, text";
const NEW_SIGNATURE = `${OLD_SIGNATURE}, integer`;
const OLD_ARGUMENTS =
	"p_unit_id uuid, p_primary_tenant_id uuid, p_start_date date, p_end_date date, p_rent_amount numeric, p_security_deposit numeric, p_payment_day integer, p_rent_currency text DEFAULT 'USD'::text, p_lease_status text DEFAULT 'draft'::text";
const NEW_ARGUMENTS = `${OLD_ARGUMENTS}, p_grace_period_days integer DEFAULT NULL::integer`;

/** SQL with its `--` comment lines removed, so prose cannot satisfy a pin. */
const code = (text: string) =>
	text
		.split("\n")
		.filter((line) => !/^\s*--/.test(line))
		.join("\n");

/** The one function body in a file: the text between its `$function$` markers. */
function body(text: string): string {
	const parts = text.split("$function$");
	expect(parts).toHaveLength(3);
	return parts[1] ?? "";
}

const md5 = (text: string) => createHash("md5").update(text).digest("hex");

/** Statements of a kind in a file's code, each on one line. */
const statements = (text: string, keyword: string) =>
	(code(text).match(new RegExp(`^${keyword}\\b[^;]*;`, "gim")) ?? []).map(
		(statement) => statement.replace(/\s+/g, " "),
	);

const newBody = body(sql);

describe("bulk_import_create_lease is re-created, never overloaded", () => {
	it("drops the nine-argument function before it creates the ten-argument one", () => {
		const text = code(sql);
		const drop = `drop function public.bulk_import_create_lease(${OLD_SIGNATURE});`;
		const create = `create function public.bulk_import_create_lease(${NEW_ARGUMENTS})\n`;
		expect(text.split(drop)).toHaveLength(2);
		expect(text.split(create)).toHaveLength(2);
		expect(text.indexOf(create)).toBeGreaterThan(text.indexOf(drop));
	});

	it("defines the function once, and never with CREATE OR REPLACE", () => {
		const text = code(sql);
		expect(text.match(/create\s+(or\s+replace\s+)?function\b/gi)).toEqual([
			"create function",
		]);
		expect(statements(sql, "drop")).toHaveLength(1);
	});

	it("keeps it SECURITY DEFINER with search_path public, returning the lease id", () => {
		expect(code(sql)).toContain(
			`(${NEW_ARGUMENTS})\n returns uuid\n language plpgsql\n security definer\n set search_path to 'public'\nas $function$`,
		);
	});

	it("gives the new argument a default, so the eight-argument call of the bundle before it still resolves", () => {
		expect(NEW_ARGUMENTS).toMatch(
			/, p_grace_period_days integer DEFAULT NULL::integer$/,
		);
		expect(code(sql)).toContain(NEW_ARGUMENTS);
	});
});

describe("bulk_import_create_lease keeps production's ACL across the drop", () => {
	it("revokes from public, anon, authenticated and service_role, then grants authenticated alone", () => {
		// service_role is in the revoke: a newly created function gets it from
		// the project's default privileges, and production's ACL has none.
		const revoke = `revoke all on function public.bulk_import_create_lease(${NEW_SIGNATURE}) from public, anon, authenticated, service_role;`;
		const grant = `grant execute on function public.bulk_import_create_lease(${NEW_SIGNATURE}) to authenticated;`;
		expect(statements(sql, "revoke")).toEqual([revoke]);
		// The only grant in the file: nothing reaches anon or public.
		expect(statements(sql, "grant")).toEqual([grant]);
		const text = code(sql).replace(/\s+/g, " ");
		expect(text.indexOf(grant)).toBeGreaterThan(text.indexOf(revoke));
		expect(text.indexOf(revoke)).toBeGreaterThan(
			text.indexOf("create function"),
		);
	});
});

describe("the body starts from production's and changes three clauses", () => {
	it("the newest earlier definition is production's body", () => {
		expect(md5(body(previous))).toBe(PRODUCTION_MD5);
	});

	it("the migrated body is the one the header names", () => {
		expect(md5(newBody)).toBe(MIGRATED_MD5);
		expect(sql).toContain(`--   md5(prosrc) before: ${PRODUCTION_MD5}\n`);
		expect(sql).toContain(`--   md5(prosrc) after:  ${MIGRATED_MD5}\n`);
	});

	it("accepts draft and active only, and refuses a null status with the same message", () => {
		expect(code(newBody)).toContain(
			"  if p_lease_status is null or p_lease_status not in ('draft', 'active') then\n    raise exception 'Lease status must be draft or active';\n  end if;\n",
		);
		// Still named as an overlapping status, so only the check may hold it.
		expect(code(newBody).match(/pending_signature/g)).toHaveLength(1);
		expect(code(newBody)).toContain(
			"l.lease_status in ('draft', 'pending_signature', 'active')",
		);
	});

	it("refuses a grace period outside 0..30 with a readable message", () => {
		expect(code(newBody)).toContain(
			"  if p_grace_period_days < 0 or p_grace_period_days > 30 then\n    raise exception 'Grace period must be between 0 and 30 days';\n  end if;\n",
		);
	});

	it("stores the grace period, 0 when the argument is left out", () => {
		expect(code(newBody)).toContain(
			"    rent_currency, security_deposit, payment_day, lease_status, owner_user_id,\n    grace_period_days\n  ) values (\n    p_unit_id, p_primary_tenant_id, p_start_date, p_end_date, p_rent_amount,\n    upper(p_rent_currency), p_security_deposit, p_payment_day, p_lease_status, v_owner_id,\n    coalesce(p_grace_period_days, 0)\n  )",
		);
	});

	it("checks both before it reads or writes a row", () => {
		const text = code(newBody);
		const firstRead = text.indexOf("from public.units");
		expect(firstRead).toBeGreaterThan(-1);
		expect(text.indexOf("'Lease status must be draft or active'")).toBeLessThan(
			firstRead,
		);
		expect(
			text.indexOf("'Grace period must be between 0 and 30 days'"),
		).toBeLessThan(firstRead);
	});

	it("leaves every other line of production's body as it was", () => {
		const changed = new Set(newBody.split("\n"));
		const lost = body(previous)
			.split("\n")
			.filter((line) => !changed.has(line));
		expect(lost).toEqual([
			"  if p_lease_status not in ('draft', 'pending_signature', 'active') then",
			"    raise exception 'Lease status must be draft, pending_signature, or active';",
			"    rent_currency, security_deposit, payment_day, lease_status, owner_user_id",
			"    upper(p_rent_currency), p_security_deposit, p_payment_day, p_lease_status, v_owner_id",
		]);
	});

	it("is plain ASCII, so a tool that decodes escapes cannot change it", () => {
		expect([...sql].every((char) => char.charCodeAt(0) < 128)).toBe(true);
		expect([...rollback].every((char) => char.charCodeAt(0) < 128)).toBe(true);
	});
});

describe("the rollback", () => {
	it("is named in the migration", () => {
		// By name: both files take production's timestamp when applied.
		expect(sql).toMatch(
			/\n-- Rollback: rollbacks\/\d{14}_lease_import_status_and_grace\.rollback\.sql\.\n/,
		);
	});

	it("drops the ten-argument function and re-creates the nine-argument one, once", () => {
		const text = code(rollback);
		const drop = `drop function public.bulk_import_create_lease(${NEW_SIGNATURE});`;
		const create = `create function public.bulk_import_create_lease(${OLD_ARGUMENTS})\n returns uuid\n language plpgsql\n security definer\n set search_path to 'public'\nas $function$`;
		expect(text.split(drop)).toHaveLength(2);
		expect(text.split(create)).toHaveLength(2);
		expect(text.indexOf(create)).toBeGreaterThan(text.indexOf(drop));
		expect(text.match(/create\s+(or\s+replace\s+)?function\b/gi)).toEqual([
			"create function",
		]);
	});

	it("restores production's body byte for byte", () => {
		expect(md5(body(rollback))).toBe(PRODUCTION_MD5);
		expect(body(rollback)).toBe(body(previous));
	});

	it("restates production's ACL on the nine-argument function", () => {
		expect(statements(rollback, "revoke")).toEqual([
			`revoke all on function public.bulk_import_create_lease(${OLD_SIGNATURE}) from public, anon, authenticated;`,
		]);
		expect(statements(rollback, "grant")).toEqual([
			`grant execute on function public.bulk_import_create_lease(${OLD_SIGNATURE}) to authenticated;`,
		]);
	});
});

describe("the importer sends what the function takes", () => {
	it("names both arguments as the migration declares them", () => {
		const importer = readFileSync(
			"src/components/leases/bulk-import-config.ts",
			"utf8",
		);
		expect(importer).toContain("p_lease_status: row.status,");
		expect(importer).toContain("p_grace_period_days: row.grace_period_days,");
		expect(NEW_ARGUMENTS).toContain("p_lease_status text");
		expect(NEW_ARGUMENTS).toContain("p_grace_period_days integer");
	});
});
