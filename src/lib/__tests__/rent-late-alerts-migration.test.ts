/**
 * Migration `*_rent_late_alerts.sql` of phase 66.5 (ROLL-02; D-11..D-14,
 * D-24, D-25, D-30, D-32), read as text, with its rollback.
 *
 * - rent_late_alerts holds at most one row per rent charge (charge_id is the
 *   primary key). Owners may read their own rows and write none (D-11).
 * - queue_rent_late_alerts inserts one alert per non-voided `rent` charge
 *   that became late in the last 3 days, ON CONFLICT (charge_id) DO NOTHING,
 *   and calls create_notification('rent_late', ...) for the rows it actually
 *   inserted, in the same loop: the in-app alert is exactly-once and never
 *   behind the email flag (D-12, D-24). No plan filter (D-25).
 * - claim_rent_late_alerts expires rows that are no longer late or are older
 *   than the 3-day window, then claims the rest FOR UPDATE SKIP LOCKED; the
 *   p_charge_id seam claims one charge (plan 26's verification send).
 * - invoke_send_rent_late_alerts posts to the drain, inert while the URL is
 *   empty; the email flag seeds 'false'.
 * - No cron job is scheduled here (D-32): plan 25 schedules both after the
 *   client that renders rent_late is deployed.
 *
 * Files are found by suffix, not version: they are renamed to the production
 * version after the apply. What the queue does now is read from the NEWEST
 * migration that creates it, and the late_on comment from the newest that
 * sets it: `*_rent_late_followups.sql` re-creates the queue so an alerted
 * charge never fills its batch and its text says the rent "has not been paid
 * in full", and restates late_on as the last day the charge is not late;
 * `*_rent_late_overflow_guard.sql` re-creates the queue again so its window
 * bounds the due date by today - 3 - grace and today - 1 - grace, adding
 * nothing to an owner's due date (it also re-creates the claim with one new
 * comment, its code unchanged). Everything else here is this file's own.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_rent_late_alerts";

/** Every migration file, oldest first: the version prefix sorts by time. */
const MIGRATION_FILES = readdirSync(MIGRATIONS)
	.filter((file) => file.endsWith(".sql"))
	.sort();

/**
 * The raw text of the newest migration whose code (comments stripped)
 * contains `needle`: the one whose statement is live.
 */
function newestWith(needle: string): string {
	const texts = MIGRATION_FILES.map((file) =>
		readFileSync(join(MIGRATIONS, file), "utf8"),
	).filter((text) => code(text).includes(needle));
	expect(texts.length, needle).toBeGreaterThan(0);
	return texts.at(-1) ?? "";
}

/**
 * The one file in `dir` named a version and then `suffix`: the version must
 * come right before it, or `*_schedule_rent_late_alerts.sql` and its
 * rollback would match too.
 */
function readBySuffix(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter(
		(file) => /^\d{14}_/.test(file) && file.slice(14) === suffix,
	);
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
		`create or replace function public\\.${name}\\(.*?\\$function\\$.*?\\$function\\$;`,
		"i",
	).exec(sql);
	expect(match, name).not.toBeNull();
	return match?.[0] ?? "";
}

/** The raw text (comments kept) of a function definition, by name. */
function rawDefinition(rawSql: string, name: string): string {
	const match = new RegExp(
		`create or replace function public\\.${name}\\([\\s\\S]*?\\$function\\$[\\s\\S]*?\\$function\\$;`,
		"i",
	).exec(rawSql);
	expect(match, name).not.toBeNull();
	return match?.[0] ?? "";
}

/** The statement starting at `start`, up to and including its `;`. */
function statement(sql: string, start: string): string {
	const at = sql.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	return sql.slice(at, sql.indexOf(";", at) + 1);
}

/** Every function the migration creates, with its argument types. */
const SIGNATURES: Record<string, string> = {
	unit_display_label: "text",
	queue_rent_late_alerts: "uuid",
	claim_rent_late_alerts: "integer, uuid",
	invoke_send_rent_late_alerts: "",
};

/** The only function grants the migration may make. */
const ALLOWED_GRANTS = [
	"grant execute on function public.queue_rent_late_alerts(uuid) to service_role;",
	"grant execute on function public.claim_rent_late_alerts(integer, uuid) to service_role;",
];

const DELIVERY_STATUSES = [
	"pending",
	"claimed",
	"sent",
	"suppressed",
	"failed",
	"expired",
];

const APP_CONFIG_SEEDS: Array<[string, string]> = [
	["rent_late_delivery_enabled", "false"],
	["rent_late.drain_url", ""],
	["rent_late.drain_secret", ""],
	["sentry.cron.send_rent_late_alerts_url", ""],
];

/* Finders: each returns the defects it sees; the negative controls plant one. */

function cronCalls(sql: string): string[] {
	return sql.match(/\bcron\.\w+\s*\(/gi) ?? [];
}

function createdFunctions(sql: string): string[] {
	return [
		...sql.matchAll(/create or replace function public\.([a-z_]+)\(/gi),
	].map((match) => match[1] ?? "");
}

function missingRevokes(sql: string): string[] {
	return Object.entries(SIGNATURES)
		.filter(([name, args]) => {
			const defined = sql.search(
				new RegExp(`create or replace function public\\.${name}\\(`, "i"),
			);
			const revoke = sql.indexOf(
				`revoke all on function public.${name}(${args}) from public, anon, authenticated;`,
				defined,
			);
			return defined < 0 || revoke < 0;
		})
		.map(([name]) => name);
}

function badGrants(sql: string): string[] {
	const grants = sql.match(/\bgrant\b[^;]*\bon\s+function\b[^;]*;/gi) ?? [];
	return grants.filter((grant) => !ALLOWED_GRANTS.includes(grant));
}

function queueTypeDefects(queue: string): string[] {
	const defects: string[] = [];
	if (!queue.includes("c.type = 'rent'")) defects.push("no c.type = 'rent'");
	if (/c\.type\s+in\s*\(/i.test(queue)) defects.push("c.type in (...)");
	if (/c\.type\s*<>/i.test(queue)) defects.push("c.type <> ...");
	return defects;
}

function seedDefects(sql: string): string[] {
	const insert =
		/insert into public\.app_config \(key, value\) values (.*?) on conflict \(key\) do nothing;/i.exec(
			sql,
		);
	if (!insert) return ["no app_config insert ... on conflict (key) do nothing"];
	const seeded = [
		...(insert[1] ?? "").matchAll(/\('([a-z_.]+)', '([^']*)'\)/g),
	].map((match): [string, string] => [match[1] ?? "", match[2] ?? ""]);
	return APP_CONFIG_SEEDS.filter(
		([key, value]) => !seeded.some(([k, v]) => k === key && v === value),
	)
		.map(([key, value]) => `${key} != '${value}'`)
		.concat(
			seeded.length === APP_CONFIG_SEEDS.length
				? []
				: [`${seeded.length} seeds, expected ${APP_CONFIG_SEEDS.length}`],
		);
}

/** The queue's skip of alerted charges, which must come before its cap. */
const SKIP_ALERTED =
	"and not exists (select 1 from public.rent_late_alerts a where a.charge_id = c.id) order by c.id limit 10000 on conflict (charge_id) do nothing";

function batchDefects(queue: string): string[] {
	const defects: string[] = [];
	if (!queue.includes(SKIP_ALERTED)) {
		defects.push("alerted charges are left to ON CONFLICT, after the cap");
	}
	return defects;
}

/** The S9 text: the charge "has not been paid in full", never "is unpaid". */
const S9_MESSAGE =
	"'Rent of ' || to_char(v_amount, 'FM$999,999,990.00') || ' due ' || to_char(v_due, 'Mon FMDD, YYYY') || coalesce(' for ' || v_tenant, '') || ' at ' || coalesce(v_property || ', ', '') || public.unit_display_label(v_unit_number) || ' has not been paid in full.'";

function messageDefects(queue: string): string[] {
	const defects: string[] = [];
	if (!queue.includes(S9_MESSAGE)) defects.push("not the S9 message");
	if (queue.includes("is unpaid")) defects.push("says is unpaid");
	return defects;
}

/** late_on = due + grace: the LAST day the charge is not late. */
function lateOnDefects(comment: string): string[] {
	const defects: string[] = [];
	if (!comment.includes("The last day the charge is not late")) {
		defects.push("not the last day the charge is not late");
	}
	if (comment.includes("became late")) defects.push("says became late");
	return defects;
}

function tableGrants(sql: string): string[] {
	return (
		sql.match(
			/\b(?:grant|revoke)\b[^;]*\bon\s+table\s+public\.rent_late_alerts\b[^;]*;/gi,
		) ?? []
	);
}

function tablePolicies(sql: string): string[] {
	return (
		sql.match(/create policy [a-z_]+ on public\.rent_late_alerts\b[^;]*;/gi) ??
		[]
	);
}

const RAW = readBySuffix(MIGRATIONS, `${NAME}.sql`);
const SQL = code(RAW);
const ROLLBACK = code(readBySuffix(ROLLBACKS, `${NAME}.rollback.sql`));
const RAW_QUEUE_FILE = newestWith(
	"create or replace function public.queue_rent_late_alerts(",
);
const QUEUE = definition(code(RAW_QUEUE_FILE), "queue_rent_late_alerts");
const LATE_ON_COMMENT = statement(
	code(newestWith("comment on column public.rent_late_alerts.late_on is")),
	"comment on column public.rent_late_alerts.late_on is",
);
const CLAIM = definition(SQL, "claim_rent_late_alerts");
const INVOKER = definition(SQL, "invoke_send_rent_late_alerts");
const LABEL = definition(SQL, "unit_display_label");

describe("rent_late_alerts: one alert per charge, owner read-only (D-11)", () => {
	it("keys the table on the charge and cascades with it", () => {
		const table = statement(SQL, "create table public.rent_late_alerts (");
		expect(table).toContain(
			"charge_id uuid primary key references public.rent_charges(id) on delete cascade",
		);
		expect(table).toContain(
			"lease_id uuid not null references public.leases(id) on delete cascade",
		);
		expect(table).toContain(
			"owner_user_id uuid not null references public.users(id) on delete cascade",
		);
		expect(table).toContain("late_on date not null");
		expect(table).toContain(
			`delivery_status text not null default 'pending' check (delivery_status in (${DELIVERY_STATUSES.map((s) => `'${s}'`).join(", ")}))`,
		);
		expect(table).toContain("attempt_count integer not null default 0");
		expect(table).toContain("created_at timestamptz not null default now()");
		for (const column of ["claimed_at", "notified_at", "emailed_at"]) {
			expect(table).toContain(`${column} timestamptz`);
		}
		expect(table).toContain("resend_message_id text");
	});

	it("documents late_on as the last day the charge is not late", () => {
		expect(lateOnDefects(LATE_ON_COMMENT)).toEqual([]);
	});

	it("indexes the claim order, the owner and the lease", () => {
		expect(SQL).toContain(
			"on public.rent_late_alerts (delivery_status, created_at);",
		);
		expect(SQL).toContain("on public.rent_late_alerts (owner_user_id);");
		expect(SQL).toContain("on public.rent_late_alerts (lease_id);");
	});

	it("enables RLS with one SELECT policy for the owner and no write policy", () => {
		expect(SQL).toContain(
			"alter table public.rent_late_alerts enable row level security;",
		);
		expect(tablePolicies(SQL)).toEqual([
			"create policy rent_late_alerts_select_own on public.rent_late_alerts for select to authenticated using (owner_user_id = (select auth.uid()));",
		]);
	});

	it("leaves the client roles SELECT for authenticated and nothing else", () => {
		expect(tableGrants(SQL)).toEqual([
			"revoke all on table public.rent_late_alerts from anon, authenticated;",
			"grant select on table public.rent_late_alerts to authenticated;",
		]);
	});
});

describe("queue_rent_late_alerts: in-app alert in the same transaction (D-12, D-24, D-25)", () => {
	it("is SECURITY DEFINER with a pinned search_path and the p_lease_id seam", () => {
		expect(QUEUE).toMatch(
			/^create or replace function public\.queue_rent_late_alerts\(p_lease_id uuid default null\) returns integer language plpgsql security definer set search_path = public as \$function\$/,
		);
		expect(QUEUE).toContain("(p_lease_id is null or c.lease_id = p_lease_id)");
	});

	it("alerts rent lines only, through the shared late rule, on the UTC day", () => {
		expect(queueTypeDefects(QUEUE)).toEqual([]);
		expect(QUEUE).toContain("c.reverses_id is null");
		expect(QUEUE).toContain(
			"not exists (select 1 from public.rent_charges v where v.reverses_id = c.id and v.owner_user_id = c.owner_user_id)",
		);
		expect(QUEUE).toContain(
			"public.rent_charge_is_late(c.type, false, c.due_date, l.grace_period_days, c.amount, (select sum(rr.amount) from public.rent_receipts rr where rr.charge_id = c.id and rr.owner_user_id = c.owner_user_id), current_date)",
		);
		expect(QUEUE).toContain(
			"l.lease_status not in ('draft', 'pending_signature', 'inactive')",
		);
		expect(QUEUE).toContain("l.owner_user_id = c.owner_user_id");
	});

	it("looks back 3 days and caps the batch", () => {
		expect(QUEUE).toContain(
			"c.due_date between current_date - 3 - greatest(coalesce(l.grace_period_days, 0), 0) and current_date - 1 - greatest(coalesce(l.grace_period_days, 0), 0)",
		);
		expect(QUEUE).toContain("order by c.id limit 10000");
	});

	it("leaves out an alerted charge before the cap, so alerted charges never fill it", () => {
		expect(batchDefects(QUEUE)).toEqual([]);
	});

	it("notifies only the rows it inserted, inside the insert-returning loop", () => {
		const loop =
			/for r in insert into public\.rent_late_alerts \(charge_id, lease_id, owner_user_id, late_on\) select .*? on conflict \(charge_id\) do nothing returning (.*?) loop (.*?) end loop;/i.exec(
				QUEUE,
			);
		expect(loop).not.toBeNull();
		const body = loop?.[2] ?? "";
		expect(body).toContain(
			"perform public.create_notification( r.owner_user_id, 'rent_late', 'Rent is late',",
		);
		expect(body).toContain(
			"'lease', r.lease_id, '/leases/' || r.lease_id || '?tab=ledger' );",
		);
		expect(body).toContain(
			"update public.rent_late_alerts a set notified_at = now() where a.charge_id = r.charge_id;",
		);
		expect(QUEUE.match(/create_notification\(/g)).toHaveLength(1);
	});

	it("writes the S9 message, never the banned phrase", () => {
		expect(messageDefects(QUEUE)).toEqual([]);
		expect(QUEUE).toContain("coalesce(' for ' || v_tenant, '')");
		expect(QUEUE).toContain("public.unit_display_label(v_unit_number)");
		for (const raw of [RAW, RAW_QUEUE_FILE]) {
			expect(raw.toLowerCase()).not.toMatch(/(paid|pay|record|collect) rent/);
		}
	});

	it("has no plan filter: a lapsed owner still gets the in-app alert (D-25)", () => {
		expect(QUEUE).not.toMatch(/owner_plan_admits|subscription_status/);
	});

	it("documents the UTC day and the 06:20 UTC slot (DATE-03, D-24)", () => {
		const raw = rawDefinition(RAW_QUEUE_FILE, "queue_rent_late_alerts");
		expect(raw).toContain("UTC day on purpose (66.3.1 DATE-03");
		expect(raw).toContain("06:20 UTC");
	});
});

describe("claim_rent_late_alerts: expire, then claim (D-24, Pitfall 8)", () => {
	it("is SECURITY DEFINER with the p_charge_id seam and the drain's columns", () => {
		expect(CLAIM).toMatch(
			/^create or replace function public\.claim_rent_late_alerts\(p_limit integer default 100, p_charge_id uuid default null\) returns table\(charge_id uuid, lease_id uuid, owner_user_id uuid, late_on date, attempt_count integer, owner_email text, owner_name text, subscription_status text, subscription_plan text, tenant_name text, property_name text, unit_label text, amount numeric, due_date date, grace_days integer\) language plpgsql security definer set search_path = public as \$function\$/,
		);
		expect(CLAIM).toContain(
			"(p_charge_id is null or a.charge_id = p_charge_id)",
		);
		expect(CLAIM).toContain(
			"(p_charge_id is null or x.charge_id = p_charge_id)",
		);
	});

	it("expires rows no longer late or outside the 3-day window before claiming", () => {
		const expire = CLAIM.indexOf("set delivery_status = 'expired'");
		const claim = CLAIM.indexOf("set delivery_status = 'claimed'");
		expect(expire).toBeGreaterThan(0);
		expect(claim).toBeGreaterThan(expire);
		const step1 = CLAIM.slice(expire, claim);
		expect(step1).toContain("a.late_on < current_date - 3");
		expect(step1).toContain("a.created_at < now() - interval '3 days'");
		expect(step1).toContain("public.rent_charge_is_late(");
		expect(step1).toContain("c.type = 'rent'");
	});

	it("claims pending or hour-stale claimed rows, skipping locked ones", () => {
		const claim = CLAIM.slice(CLAIM.indexOf("set delivery_status = 'claimed'"));
		expect(claim).toContain(
			"(x.delivery_status = 'pending' or (x.delivery_status = 'claimed' and x.claimed_at < now() - interval '1 hour'))",
		);
		expect(claim).toContain("for update skip locked limit p_limit");
		expect(claim).toContain("attempt_count = a.attempt_count + 1");
		expect(claim).toContain("claimed_at = now()");
	});

	it("filters every joined table by the alert's owner", () => {
		for (const join of [
			"join public.rent_charges c on c.id = k.charge_id and c.owner_user_id = k.owner_user_id",
			"join public.leases l on l.id = k.lease_id and l.owner_user_id = k.owner_user_id",
			"left join public.units u on u.id = l.unit_id and u.owner_user_id = k.owner_user_id",
			"left join public.properties p on p.id = u.property_id and p.owner_user_id = k.owner_user_id",
			"left join public.tenants t on t.id = l.primary_tenant_id and t.owner_user_id = k.owner_user_id",
		]) {
			expect(CLAIM).toContain(join);
		}
	});
});

describe("unit_display_label: the SQL formatUnitName", () => {
	it("trims like JavaScript and follows isUnitIdentifier", () => {
		expect(LABEL).toMatch(
			/^create or replace function public\.unit_display_label\(p_unit_number text\) returns text language sql immutable set search_path = '' as \$function\$/,
		);
		for (const piece of [
			"public.js_trim(p_unit_number)",
			"'Unnamed unit'",
			"u ~ '^#?[0-9]' then 'Unit ' || u",
			"u !~ '^[A-Za-z0-9][A-Za-z0-9-]{0,5}$' then u",
			"u ~ '[0-9]' or u = upper(u) then 'Unit ' || u",
		]) {
			expect(LABEL).toContain(piece);
		}
	});
});

describe("invoke_send_rent_late_alerts: the drain invoker", () => {
	it("is production's invoke_send_lease_reminders with the rent_late keys", () => {
		expect(INVOKER).toMatch(
			/^create or replace function public\.invoke_send_rent_late_alerts\(\) returns void language plpgsql security definer set search_path = public, extensions as \$function\$/,
		);
		for (const key of [
			"'rent_late.drain_url'",
			"'rent_late.drain_secret'",
			"'sentry.cron.send_rent_late_alerts_url'",
		]) {
			expect(INVOKER).toContain(key);
		}
		expect(INVOKER).not.toMatch(/reminders\.|send_lease_reminders/);
		expect(INVOKER).toContain(
			"if v_url is null or v_url = '' then return; end if;",
		);
		expect(INVOKER).toContain("timeout_milliseconds := 5000");
		expect(INVOKER).toContain(
			"if coalesce(v_secret, '') <> '' and v_request_id is not null then v_status := 'ok'; else v_status := 'error'; end if;",
		);
	});
});

describe("grants (T-66.5-26)", () => {
	it("creates exactly the four listed functions", () => {
		expect(createdFunctions(SQL).sort()).toEqual(
			Object.keys(SIGNATURES).sort(),
		);
	});

	it("revokes every new function from public, anon and authenticated", () => {
		expect(missingRevokes(SQL)).toEqual([]);
	});

	it("grants EXECUTE to service_role on the queue and the claim, and nothing else", () => {
		expect(badGrants(SQL)).toEqual([]);
		for (const grant of ALLOWED_GRANTS) expect(SQL).toContain(grant);
	});
});

describe("no cron job here (D-32)", () => {
	it("calls nothing in the cron schema", () => {
		expect(cronCalls(SQL)).toEqual([]);
		expect(RAW).not.toContain("cron.schedule");
	});
});

describe("settings column and app_config seeds (D-14)", () => {
	it("adds the late-rent email opt-out, on by default", () => {
		expect(SQL).toContain(
			"alter table public.notification_settings add column rent_late boolean not null default true;",
		);
		expect(SQL).toContain(
			"comment on column public.notification_settings.rent_late is",
		);
	});

	it("seeds the email flag off and the drain keys empty", () => {
		expect(seedDefects(SQL)).toEqual([]);
	});
});

describe("rollback", () => {
	it("drops what the migration created and deletes its seeds", () => {
		for (const [name, args] of Object.entries(SIGNATURES)) {
			expect(ROLLBACK).toContain(
				`drop function if exists public.${name}(${args});`,
			);
		}
		expect(ROLLBACK).toContain("drop table if exists public.rent_late_alerts;");
		expect(ROLLBACK).toContain(
			"alter table public.notification_settings drop column if exists rent_late;",
		);
		expect(ROLLBACK).toContain(
			`delete from public.app_config where key in (${APP_CONFIG_SEEDS.map(([key]) => `'${key}'`).join(", ")});`,
		);
		expect(cronCalls(ROLLBACK)).toEqual([]);
	});
});

describe("file hygiene", () => {
	it("is pure ASCII", () => {
		expect([...RAW].filter((char) => char.charCodeAt(0) > 127)).toEqual([]);
	});
});

describe("negative controls (planted defects are reported)", () => {
	it("reports the 66.5 queue, which left alerted charges to ON CONFLICT", () => {
		expect(batchDefects(definition(SQL, "queue_rent_late_alerts"))).toEqual([
			"alerted charges are left to ON CONFLICT, after the cap",
		]);
	});

	it("reports the 66.5 queue's text, which said is unpaid", () => {
		expect(messageDefects(definition(SQL, "queue_rent_late_alerts"))).toEqual([
			"not the S9 message",
			"says is unpaid",
		]);
	});

	it("reports the 66.5 late_on comment, which said became late", () => {
		expect(
			lateOnDefects(
				statement(SQL, "comment on column public.rent_late_alerts.late_on is"),
			),
		).toEqual(["not the last day the charge is not late", "says became late"]);
	});

	it("reports a planted cron.schedule (D-32: scheduling belongs to plan 25)", () => {
		expect(
			cronCalls(
				`${SQL} select cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select public.queue_rent_late_alerts()$$);`,
			),
		).toHaveLength(1);
	});

	it("reports a missing revoke for the claim", () => {
		expect(
			missingRevokes(
				SQL.replace(
					"revoke all on function public.claim_rent_late_alerts(integer, uuid) from public, anon, authenticated;",
					"",
				),
			),
		).toEqual(["claim_rent_late_alerts"]);
	});

	it("reports EXECUTE granted to authenticated on the queue", () => {
		expect(
			badGrants(
				`${SQL} grant execute on function public.queue_rent_late_alerts(uuid) to authenticated;`,
			),
		).toEqual([
			"grant execute on function public.queue_rent_late_alerts(uuid) to authenticated;",
		]);
	});

	it("reports a queue that also alerts late fees", () => {
		expect(
			queueTypeDefects(
				QUEUE.replace("c.type = 'rent'", "c.type in ('rent', 'late_fee')"),
			),
		).toEqual(["no c.type = 'rent'", "c.type in (...)"]);
	});

	it("reports the email flag seeded 'true'", () => {
		expect(
			seedDefects(
				SQL.replace(
					"('rent_late_delivery_enabled', 'false')",
					"('rent_late_delivery_enabled', 'true')",
				),
			),
		).toEqual(["rent_late_delivery_enabled != 'false'"]);
	});

	it("reports a write grant on the table to authenticated", () => {
		expect(
			tableGrants(
				SQL.replace(
					"grant select on table public.rent_late_alerts to authenticated;",
					"grant select, insert on table public.rent_late_alerts to authenticated;",
				),
			),
		).not.toEqual([
			"revoke all on table public.rent_late_alerts from anon, authenticated;",
			"grant select on table public.rent_late_alerts to authenticated;",
		]);
	});

	it("reports a second, write policy on the table", () => {
		expect(
			tablePolicies(
				`${SQL} create policy rent_late_alerts_insert_own on public.rent_late_alerts for insert to authenticated with check (owner_user_id = (select auth.uid()));`,
			),
		).toHaveLength(2);
	});
});
