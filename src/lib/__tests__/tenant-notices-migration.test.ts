/**
 * Migration `*_tenant_notices.sql` of phase 66.5 (D-20, D-26), read as text,
 * with its rollback.
 *
 * - public.tenant_notices records every late-notice email send-tenant-notice
 *   attempts. The service role is its only writer; an owner reads its own
 *   rows through one SELECT policy and writes none (no write policy, RLS on).
 * - gate_events_feature_check gains 'tenant_notice', so a 402 from
 *   send-tenant-notice records its analytics row instead of raising
 *   (RESEARCH Pitfall 4).
 * - get_gate_conversion_stats reports a fixed list of features; it gains the
 *   tenant_notice row (upgrade source tenant_notice_gate) and is otherwise the
 *   production body (md5 of prosrc 48f70a19f8b24113556e59def2b7a971, kept
 *   verbatim in the rollback).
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
const NAME = "_tenant_notices";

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

/** The statement starting at `start`, up to and including its `;`. */
function statement(sql: string, start: string): string {
	const at = sql.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	return sql.slice(at, sql.indexOf(";", at) + 1);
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

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** Every `create policy` statement on public.tenant_notices. */
function noticePolicies(sql: string): string[] {
	return (
		sql.match(/create policy [^;]*? on public\.tenant_notices\b[^;]*;/gi) ?? []
	);
}

/**
 * Policies that let an owner write: any command but SELECT. A policy with no
 * `for` clause applies to ALL commands, so it is reported too.
 */
function writePolicies(sql: string): string[] {
	return noticePolicies(sql).filter(
		(policy) => !/\bfor select\b/i.test(policy),
	);
}

/** `auth.uid()` calls not wrapped as `(select auth.uid())` (per-row re-evaluation). */
function bareAuthUid(sql: string): string[] {
	return sql.match(/(?<!\(select )auth\.uid\(\)/gi) ?? [];
}

/** The values a gate_events feature CHECK lists, in order. */
function gateValues(sql: string): string[] {
	const match =
		/add constraint gate_events_feature_check check \(feature = any \(array\[(.*?)\]\)\)/i.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return [...(match?.[1] ?? "").matchAll(/'([a-z_]+)'::text/g)].map(
		(value) => value[1] ?? "",
	);
}

function missingGateValues(values: string[], required: string[]): string[] {
	return required
		.filter((value) => !values.includes(value))
		.map((value) => `missing ${value}`);
}

const LIVE_FEATURES = ["esign", "premium_reports"];
const FEATURES = [...LIVE_FEATURES, "tenant_notice"];
const PRODUCTION_STATS_MD5 = "48f70a19f8b24113556e59def2b7a971";

const TABLE =
	"create table public.tenant_notices ( id uuid primary key default gen_random_uuid(), owner_user_id uuid not null references public.users(id) on delete cascade, lease_id uuid not null references public.leases(id) on delete cascade, tenant_id uuid not null references public.tenants(id) on delete cascade, document_id uuid references public.documents(id) on delete set null, kind text not null check (kind in ('late_rent')), period_month date not null check (period_month = date_trunc('month', period_month)::date), email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed')), resend_message_id text, emailed_at timestamptz, created_at timestamptz not null default now() );";

const POLICY =
	"create policy tenant_notices_select_own on public.tenant_notices for select to authenticated using (owner_user_id = (select auth.uid()));";

/** The row get_gate_conversion_stats gains, whitespace collapsed. */
const TENANT_NOTICE_ROW =
	" union all select 'tenant_notice'::text as feature, 'tenant_notice_gate'::text as source";

const RAW = readBySuffix(MIGRATIONS, `${NAME}.sql`);
const RAW_ROLLBACK = readBySuffix(ROLLBACKS, `${NAME}.rollback.sql`);
const SQL = code(RAW);
const ROLLBACK = code(RAW_ROLLBACK);

describe("tenant_notices: the late-notice send record", () => {
	it("has every column, FK and CHECK of the contract", () => {
		expect(statement(SQL, "create table public.tenant_notices")).toBe(TABLE);
	});

	it("indexes the dialog's latest-row read and every FK", () => {
		expect(SQL).toContain(
			"create index tenant_notices_lease_period_idx on public.tenant_notices (lease_id, kind, period_month, created_at desc);",
		);
		expect(SQL).toContain(
			"create index tenant_notices_owner_user_id_idx on public.tenant_notices (owner_user_id);",
		);
		expect(SQL).toContain(
			"create index tenant_notices_tenant_id_idx on public.tenant_notices (tenant_id);",
		);
		expect(SQL).toContain(
			"create index tenant_notices_document_id_idx on public.tenant_notices (document_id);",
		);
	});

	it("enables RLS and has exactly one policy: owner SELECT through (select auth.uid())", () => {
		expect(
			SQL.split("alter table public.tenant_notices enable row level security;"),
		).toHaveLength(2);
		expect(noticePolicies(SQL)).toEqual([POLICY]);
		expect(writePolicies(SQL)).toEqual([]);
		expect(bareAuthUid(SQL)).toEqual([]);
		expect(SQL).not.toMatch(/alter policy|\bgrant\b/i);
	});

	it("names its writer and reader in the table comment", () => {
		const comment = statement(SQL, "comment on table public.tenant_notices");
		expect(comment).toContain("send-tenant-notice");
		expect(comment).toContain("service role");
		expect(comment).toContain("late-notice dialog");
	});
});

describe("gate_events_feature_check: the notice paywall event", () => {
	it("re-creates the CHECK with esign, premium_reports and tenant_notice", () => {
		expect(SQL).toContain(
			"alter table public.gate_events drop constraint if exists gate_events_feature_check;",
		);
		const values = gateValues(SQL);
		expect(missingGateValues(values, FEATURES)).toEqual([]);
		expect(values).toEqual(FEATURES);
	});
});

describe("get_gate_conversion_stats: reports tenant_notice hits", () => {
	const stats = definition(SQL, "get_gate_conversion_stats");

	it("adds the tenant_notice feature with its upgrade source, once", () => {
		expect(stats.split(TENANT_NOTICE_ROW)).toHaveLength(2);
	});

	it("is otherwise the production body", () => {
		expect(stats.replace(TENANT_NOTICE_ROW, "")).toBe(
			definition(ROLLBACK, "get_gate_conversion_stats"),
		);
	});
});

describe("the migration file", () => {
	it("is pure ASCII", () => {
		expect([...RAW].filter((char) => char.charCodeAt(0) > 127)).toEqual([]);
	});
});

describe("the rollback restores production", () => {
	it("drops tenant_notices and restores the two-value CHECK", () => {
		expect(ROLLBACK).toContain("drop table if exists public.tenant_notices;");
		expect(ROLLBACK).toContain(
			"alter table public.gate_events drop constraint if exists gate_events_feature_check;",
		);
		expect(gateValues(ROLLBACK)).toEqual(LIVE_FEATURES);
	});

	it("holds the production stats body byte for byte", () => {
		expect(
			createHash("md5")
				.update(prosrc(RAW_ROLLBACK, "get_gate_conversion_stats"))
				.digest("hex"),
		).toBe(PRODUCTION_STATS_MD5);
		expect(ROLLBACK).not.toContain("tenant_notice_gate");
	});

	it("is pure ASCII", () => {
		expect(
			[...RAW_ROLLBACK].filter((char) => char.charCodeAt(0) > 127),
		).toEqual([]);
	});
});

describe("negative controls: each finder reports its planted defect", () => {
	it("reports a policy with a bare auth.uid()", () => {
		const planted = SQL.replace(
			"owner_user_id = (select auth.uid())",
			"owner_user_id = auth.uid()",
		);
		expect(bareAuthUid(planted)).toEqual(["auth.uid()"]);
	});

	it("reports a for insert policy", () => {
		const planted = `${SQL} create policy tenant_notices_insert_own on public.tenant_notices for insert to authenticated with check (owner_user_id = (select auth.uid()));`;
		expect(writePolicies(planted)).toHaveLength(1);
	});

	it("reports a policy with no for clause (it applies to ALL)", () => {
		const planted = `${SQL} create policy tenant_notices_own on public.tenant_notices to authenticated using (owner_user_id = (select auth.uid()));`;
		expect(writePolicies(planted)).toHaveLength(1);
	});

	it("reports a gate CHECK missing premium_reports", () => {
		const planted = SQL.replace("'premium_reports'::text, ", "");
		expect(missingGateValues(gateValues(planted), FEATURES)).toEqual([
			"missing premium_reports",
		]);
	});
});
