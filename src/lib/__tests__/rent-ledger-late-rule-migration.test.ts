/**
 * Migration `*_rent_ledger_late_rule.sql` of phase 66.5 (D-05, D-23, D-29),
 * read as text, with its rollback.
 *
 * - public.rent_charge_is_late holds the late rule once. The ledger summary,
 *   the rent roll and the late-rent alert queue and claim all call it, so the
 *   rule cannot drift between them (D-05). Only SECURITY DEFINER callers run
 *   it: no role is granted EXECUTE.
 * - get_lease_ledger_summary is the production body (md5 of prosrc
 *   ed073cce328349dc00927fe1475e7e46, kept verbatim in the rollback) with its
 *   two inline copies of the rule replaced by helper calls, and nothing else.
 * - rent_receipts_insert compares the charge's lease with
 *   rent_receipts.lease_id. Production reads c.lease_id = c.lease_id, which is
 *   always true (D-29).
 * - notifications_notification_type_check keeps every live value, in order,
 *   and adds rent_late.
 *
 * Files are found by suffix, not version: they are renamed to the production
 * version after the apply.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_rent_ledger_late_rule";

function readBySuffix(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** A function definition a statement list creates, by name (any arguments). */
function definition(sql: string, name: string): string {
	const match = new RegExp(
		`create or replace function public\\.${name}\\(.*?\\) .*? \\$function\\$;`,
		"i",
	).exec(sql);
	expect(match, name).not.toBeNull();
	return match?.[0] ?? "";
}

/** The exact source between a function's `$function$` delimiters (prosrc). */
function prosrc(rawSql: string, name: string): string {
	const match = new RegExp(
		`function public\\.${name}\\([\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$`,
		"i",
	).exec(rawSql);
	expect(match, name).not.toBeNull();
	return match?.[1] ?? "";
}

/** The statement starting at `start`, up to and including its `;`. */
function statement(sql: string, start: string): string {
	const at = sql.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	return sql.slice(at, sql.indexOf(";", at) + 1);
}

/** The values a notification type CHECK lists, in order. */
function checkValues(sql: string): string[] {
	const match =
		/add constraint notifications_notification_type_check check \(notification_type = any \(array\[(.*?)\]\)\)/i.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return [...(match?.[1] ?? "").matchAll(/'([a-z_]+)'::text/g)].map(
		(value) => value[1] ?? "",
	);
}

const HELPER_ARGS = "text, boolean, date, integer, numeric, numeric, date";
const PRODUCTION_SUMMARY_MD5 = "ed073cce328349dc00927fe1475e7e46";

/** The rule as production's summary writes it, twice. */
const INLINE_RULE =
	"where c.type in ('rent', 'late_fee', 'manual_charge') and c.reverses_id is null and not exists (select 1 from c v where v.reverses_id = c.id) and c.due_date + v_grace < v_today and c.amount > coalesce( (select sum(rr.amount) from r rr where rr.charge_id = c.id), 0)";
/** The same rule through the helper. */
const HELPER_CALL =
	"where public.rent_charge_is_late( c.type, (c.reverses_id is not null or exists (select 1 from c v where v.reverses_id = c.id)), c.due_date, v_grace, c.amount, (select sum(rr.amount) from r rr where rr.charge_id = c.id), v_today)";

const LIVE_TYPES = [
	"maintenance",
	"lease",
	"payment",
	"system",
	"lease_signed",
	"lease_executed",
	"lease_finalize_failed",
	"maintenance_created",
	"maintenance_status",
	"lease_renewal_reminder",
	"application_received",
];

/** Production's with-check expression (pg_get_expr), whitespace collapsed. */
const PRODUCTION_POLICY =
	"((owner_user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1 FROM leases l WHERE ((l.id = rent_receipts.lease_id) AND (l.owner_user_id = ( SELECT auth.uid() AS uid))))) AND (EXISTS ( SELECT 1 FROM rent_charges c WHERE ((c.id = rent_receipts.charge_id) AND (c.lease_id = c.lease_id) AND (c.owner_user_id = ( SELECT auth.uid() AS uid))))))";

/* Finders: each returns the defects it sees; the negative controls plant one. */

function inlineRuleCopies(summary: string): string[] {
	return summary.match(/due_date\s*\+\s*v_grace\s*</gi) ?? [];
}

function checkDefects(values: string[], live: string[]): string[] {
	const defects = live
		.filter((value) => !values.includes(value))
		.map((value) => `missing ${value}`);
	const kept = values.filter((value) => live.includes(value));
	if (defects.length === 0 && kept.join(",") !== live.join(",")) {
		defects.push("live values reordered");
	}
	return defects;
}

function unqualifiedLeaseIds(policy: string): string[] {
	return policy.match(/\b[a-z]\.(?:lease_id|id)\s*=\s*lease_id\b/gi) ?? [];
}

function helperGrants(sql: string): string[] {
	return (
		sql.match(
			/\bgrant\s+[a-z, ]*\bon\s+function\s+public\.rent_charge_is_late\b[^;]*;/gi,
		) ?? []
	);
}

const RAW = readBySuffix(MIGRATIONS, `${NAME}.sql`);
const RAW_ROLLBACK = readBySuffix(ROLLBACKS, `${NAME}.rollback.sql`);
const SQL = code(RAW);
const ROLLBACK = code(RAW_ROLLBACK);

describe("rent_charge_is_late: the late rule, once", () => {
	it("is an immutable sql function with an empty search_path and the D-05 predicate", () => {
		expect(definition(SQL, "rent_charge_is_late")).toBe(
			"create or replace function public.rent_charge_is_late( p_type text, p_is_voided boolean, p_due_date date, p_grace integer, p_amount numeric, p_paid numeric, p_today date ) returns boolean language sql immutable set search_path = '' as $function$ select p_type in ('rent', 'late_fee', 'manual_charge') and not p_is_voided and p_due_date + greatest(coalesce(p_grace, 0), 0) < p_today and p_amount > coalesce(p_paid, 0) $function$;",
		);
	});

	it("revokes EXECUTE from every client role and grants it to none", () => {
		expect(SQL).toContain(
			`revoke all on function public.rent_charge_is_late(${HELPER_ARGS}) from public, anon, authenticated;`,
		);
		expect(helperGrants(SQL)).toEqual([]);
	});
});

describe("get_lease_ledger_summary: the production body through the helper", () => {
	const summary = definition(SQL, "get_lease_ledger_summary");

	it("keeps the signature, security definer, owner day and owner check", () => {
		expect(summary).toMatch(
			/^create or replace function public\.get_lease_ledger_summary\(p_lease_id uuid, p_today date default current_date\)/i,
		);
		expect(summary).toMatch(/security definer/i);
		expect(summary).toMatch(/set search_path to 'public'/i);
		expect(summary).toContain(
			"v_today date := public.owner_local_day(p_today);",
		);
		expect(summary).toContain(
			"raise exception 'Access denied' using errcode = '42501';",
		);
	});

	it("calls the helper exactly twice and holds no inline copy of the rule", () => {
		expect(summary.split("public.rent_charge_is_late(")).toHaveLength(3);
		expect(summary.split(HELPER_CALL)).toHaveLength(3);
		expect(inlineRuleCopies(summary)).toEqual([]);
	});

	it("equals the production body everywhere outside the two filters", () => {
		const production = definition(ROLLBACK, "get_lease_ledger_summary");
		expect(production.split(INLINE_RULE)).toHaveLength(3);
		expect(summary.replaceAll(HELPER_CALL, INLINE_RULE)).toBe(production);
	});

	it("repeats the production grants and comment", () => {
		expect(SQL).toContain(
			"revoke all on function public.get_lease_ledger_summary(uuid, date) from public, anon, authenticated; grant execute on function public.get_lease_ledger_summary(uuid, date) to authenticated;",
		);
		expect(SQL).toContain(
			"comment on function public.get_lease_ledger_summary(uuid, date) is 'Owner-scoped derived summary for one lease (LEDGER-03)",
		);
	});
});

describe("rent_receipts_insert: the charge's lease is the receipt's lease", () => {
	const policy = statement(SQL, "alter policy rent_receipts_insert");

	it("qualifies both outer lease_id references", () => {
		expect(policy).toContain("l.id = rent_receipts.lease_id");
		expect(policy).toContain("c.lease_id = rent_receipts.lease_id");
		expect(policy).toContain("c.id = rent_receipts.charge_id");
		expect(unqualifiedLeaseIds(policy)).toEqual([]);
		expect(policy).not.toContain("c.lease_id = c.lease_id");
	});

	it("changes nothing else in the production expression", () => {
		expect(policy).toMatch(
			/^alter policy rent_receipts_insert on public\.rent_receipts with check \(/,
		);
		expect(policy).toContain("owner_user_id = (select auth.uid())");
		expect(policy.split("owner_user_id = (select auth.uid())")).toHaveLength(4);
	});
});

describe("notifications_notification_type_check: every live value plus rent_late", () => {
	it("lists the 11 live values in order, then rent_late", () => {
		const values = checkValues(SQL);
		expect(checkDefects(values, LIVE_TYPES)).toEqual([]);
		expect(values).toEqual([...LIVE_TYPES, "rent_late"]);
		expect(SQL).toContain(
			"alter table public.notifications drop constraint if exists notifications_notification_type_check;",
		);
	});
});

describe("the migration file", () => {
	it("is pure ASCII", () => {
		expect([...RAW].filter((char) => char.charCodeAt(0) > 127)).toEqual([]);
	});
});

describe("the rollback restores production", () => {
	it("holds the production summary body byte for byte", () => {
		expect(
			createHash("md5")
				.update(prosrc(RAW_ROLLBACK, "get_lease_ledger_summary"))
				.digest("hex"),
		).toBe(PRODUCTION_SUMMARY_MD5);
		const production = definition(ROLLBACK, "get_lease_ledger_summary");
		expect(inlineRuleCopies(production)).toHaveLength(2);
		expect(production).not.toContain("rent_charge_is_late");
	});

	it("restores the production policy expression and the 11-value CHECK", () => {
		expect(ROLLBACK).toContain(
			`alter policy rent_receipts_insert on public.rent_receipts with check ${PRODUCTION_POLICY};`,
		);
		expect(checkValues(ROLLBACK)).toEqual(LIVE_TYPES);
	});

	it("drops the helper last, once nothing references it", () => {
		const drop = `drop function if exists public.rent_charge_is_late(${HELPER_ARGS});`;
		expect(ROLLBACK.endsWith(drop)).toBe(true);
		expect(ROLLBACK.indexOf(drop)).toBeGreaterThan(
			ROLLBACK.indexOf("get_lease_ledger_summary"),
		);
	});
});

describe("negative controls: each finder reports its planted defect", () => {
	it("reports an inline copy of the rule in the summary", () => {
		const planted = definition(SQL, "get_lease_ledger_summary").replace(
			HELPER_CALL,
			INLINE_RULE,
		);
		expect(inlineRuleCopies(planted)).toHaveLength(1);
	});

	it("reports a CHECK that drops application_received", () => {
		const planted = checkValues(SQL).filter(
			(value) => value !== "application_received",
		);
		expect(checkDefects(planted, LIVE_TYPES)).toEqual([
			"missing application_received",
		]);
	});

	it("reports a CHECK that reorders the live values", () => {
		const planted = [...checkValues(SQL)].reverse();
		expect(checkDefects(planted, LIVE_TYPES)).toEqual([
			"live values reordered",
		]);
	});

	it("reports the unqualified c.lease_id = lease_id", () => {
		const planted = statement(SQL, "alter policy rent_receipts_insert").replace(
			"c.lease_id = rent_receipts.lease_id",
			"c.lease_id = lease_id",
		);
		expect(unqualifiedLeaseIds(planted)).toEqual(["c.lease_id = lease_id"]);
	});

	it("reports a grant of the helper to authenticated", () => {
		const planted = `${SQL} grant execute on function public.rent_charge_is_late(${HELPER_ARGS}) to authenticated;`;
		expect(helperGrants(planted)).toHaveLength(1);
	});
});
