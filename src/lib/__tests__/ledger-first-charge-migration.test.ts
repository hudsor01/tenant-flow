/**
 * Text-level pins on 20261221182921_ledger_first_charge_and_tracking_month
 * (pre-campaign fix list P1-2 and P1-10) and its rollback.
 *
 * What a wrong edit of that file would break without any query failing:
 * - the three bodies must be the ones the header's md5 values name, each
 *   built from production's body (the previous definition in this
 *   repository, whose md5 the header also names);
 * - generate_lease_rent_charges must charge a month only when its
 *   payment-day date is on or after both the tracking date and the lease
 *   start, with the period, the arbiter and the UTC-day comment kept;
 * - get_lease_ledger must date a charge by its due date, and change nothing
 *   else;
 * - start_lease_ledger must exist as ONE overload (a second one makes
 *   PostgREST refuse every call), with defaults on both new arguments (the
 *   deployed bundle sends three), production's ACL restated after the drop
 *   (a new function is executable by PUBLIC), and every refusal in place;
 * - the client helper must charge the same lease statuses as the SQL.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const SUFFIX = "_ledger_first_charge_and_tracking_month";

/** md5(prosrc) in production on 2026-12-21, and the file holding that body. */
const PRODUCTION = {
	generate_lease_rent_charges: {
		md5: "89fb0d4aacff89b243ffb20639c7eb17",
		suffix: "_owner_local_dates_ledger_and_jobs.sql",
	},
	get_lease_ledger: {
		md5: "c7ae21d279d2e790cc8fef5c5231bea2",
		suffix: "_lease_timeline_followups.sql",
	},
	start_lease_ledger: {
		md5: "2dca04307cc4dfaacef80980c973ed55",
		suffix: "_ledger_charges_from_tracking_date.sql",
	},
} as const;

type FunctionName = keyof typeof PRODUCTION;
const NAMES = Object.keys(PRODUCTION) as FunctionName[];

const NEW_IDENTITY = "uuid, date, numeric, boolean, numeric";
const OLD_IDENTITY = "uuid, date, numeric";
const ARBITER =
	"on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing";
const CHARGED_STATUSES = "('active','ended','expired','terminated')";

function readBySuffix(dir: string, suffix: string): string {
	const matches = readdirSync(dir).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8");
}

function md5(text: string): string {
	return createHash("md5").update(text, "utf8").digest("hex");
}

/** Every body of `name` in `sql`: the text between its $function$ markers. */
function bodies(sql: string, name: string): string[] {
	const create = new RegExp(
		`create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${name}\\s*\\(`,
		"gi",
	);
	return [...sql.matchAll(create)].map((match) => {
		const start = sql.indexOf("$function$", match.index) + "$function$".length;
		return sql.slice(start, sql.indexOf("$function$", start));
	});
}

function onlyBody(sql: string, name: string): string {
	const found = bodies(sql, name);
	expect(found).toHaveLength(1);
	return found[0] ?? "";
}

/** The SQL outside comments, on one line with single spaces. */
function code(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join(" ")
		.replace(/\s+/g, " ");
}

/** Lines of `after` that `before` lacks, and the reverse, trimmed. */
function lineDiff(before: string, after: string) {
	const trim = (text: string) =>
		text
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line.length > 0);
	const a = trim(before);
	const b = trim(after);
	return {
		removed: a.filter((line) => !b.includes(line)),
		added: b.filter((line) => !a.includes(line)),
	};
}

const migration = readBySuffix(MIGRATIONS, `${SUFFIX}.sql`);
const rollback = readBySuffix(ROLLBACKS, `${SUFFIX}.rollback.sql`);
const header = migration.slice(0, migration.indexOf("\ncreate "));
const statements = code(migration);

describe("ledger first charge migration: bodies and their md5 values", () => {
	it.each(NAMES)(
		"%s starts from production's body, and the header names both md5 values",
		(name) => {
			const previous = onlyBody(
				readBySuffix(MIGRATIONS, PRODUCTION[name].suffix),
				name,
			);
			expect(md5(previous)).toBe(PRODUCTION[name].md5);

			const section = header.slice(header.indexOf(`--   ${name}(`));
			const before = /before ([0-9a-f]{32})/.exec(section)?.[1];
			const after = /after {2}([0-9a-f]{32})/.exec(section)?.[1];
			expect(before).toBe(PRODUCTION[name].md5);
			expect(after).toBe(md5(onlyBody(migration, name)));
			expect(after).not.toBe(before);
		},
	);

	it.each(NAMES)("the rollback restores production's %s", (name) => {
		expect(md5(onlyBody(rollback, name))).toBe(PRODUCTION[name].md5);
	});

	it("both files are pure ASCII and the header names the rollback", () => {
		// biome-ignore lint/suspicious/noControlCharactersInRegex: the ASCII range is the point
		expect(/^[\x00-\x7f]*$/.test(migration)).toBe(true);
		// biome-ignore lint/suspicious/noControlCharactersInRegex: the ASCII range is the point
		expect(/^[\x00-\x7f]*$/.test(rollback)).toBe(true);
		const file = readdirSync(ROLLBACKS).find((f) =>
			f.endsWith(`${SUFFIX}.rollback.sql`),
		);
		expect(header).toContain(`\n-- Rollback: rollbacks/${file}.\n`);
	});
});

describe("generate_lease_rent_charges: due on the payment day, on or after tracking and the lease start", () => {
	const previous = onlyBody(
		readBySuffix(MIGRATIONS, PRODUCTION.generate_lease_rent_charges.suffix),
		"generate_lease_rent_charges",
	);
	const body = onlyBody(migration, "generate_lease_rent_charges");

	it("drops the clamp to the lease start", () => {
		const dueDate = /as period_start,([\s\S]*?)as due_date/.exec(body)?.[1];
		expect(dueDate).toBeTruthy();
		expect(dueDate).not.toMatch(/greatest|start_date/);
		expect(code(dueDate ?? "").trim()).toBe(
			"gs::date + ( least( l.payment_day, extract(day from (gs + interval '1 month' - interval '1 day'))::int ) - 1 )",
		);
	});

	it("filters on the later of the tracking date and the lease start", () => {
		expect(code(body)).toContain(
			`from active_periods where due_date >= greatest(ledger_start_date, start_date) ${ARBITER}`,
		);
		expect(body).toContain("l.start_date        as start_date,");
		expect(code(body)).not.toContain("where due_date >= ledger_start_date");
	});

	it("changes nothing else: the period, the arbiter and the UTC-day comment are production's", () => {
		const { removed, added } = lineDiff(previous, body);
		expect(removed).toEqual([
			"greatest(",
			"l.start_date",
			"-- Rent due before tracking began is in the opening balance.",
			"where due_date >= ledger_start_date",
		]);
		expect(added).toEqual([
			"l.start_date        as start_date,",
			"-- Rent due before tracking began is in the opening balance. Rent due",
			"-- before the lease began is not owed in full: that month is left to the",
			"-- owner (start_lease_ledger's prorated first month, or Add line).",
			"where due_date >= greatest(ledger_start_date, start_date)",
		]);
		expect(body).toContain("gs::date            as period_start,");
		expect(body).toContain("-- UTC day on purpose (66.3.1 DATE-03)");
		expect(body).toContain(ARBITER);
	});

	it("keeps its signature and stays internal", () => {
		expect(statements).toContain(
			"create or replace function public.generate_lease_rent_charges(p_lease_id uuid) returns integer language plpgsql security definer set search_path to 'public'",
		);
		expect(statements).toContain(
			"revoke all on function public.generate_lease_rent_charges(uuid) from public, anon, authenticated;",
		);
		expect(statements).not.toMatch(
			/grant[^;]*generate_lease_rent_charges[^;]*;/i,
		);
		expect(statements).not.toMatch(/drop function[^;]*generate_lease_rent/i);
	});
});

describe("get_lease_ledger: a charge is dated the day it is due", () => {
	it("changes the one expression and nothing else", () => {
		const previous = onlyBody(
			readBySuffix(MIGRATIONS, PRODUCTION.get_lease_ledger.suffix),
			"get_lease_ledger",
		);
		const { removed, added } = lineDiff(
			previous,
			onlyBody(migration, "get_lease_ledger"),
		);
		expect(removed).toEqual([
			"coalesce(c.period_start, c.created_at::date) as entry_date,",
		]);
		expect(added).toEqual([
			"coalesce(c.due_date, c.period_start, c.created_at::date) as entry_date,",
		]);
	});

	it("keeps its signature and restates production's ACL", () => {
		expect(statements).toContain(
			"create or replace function public.get_lease_ledger(p_lease_id uuid) returns jsonb language plpgsql stable security definer set search_path to 'public'",
		);
		expect(statements).toContain(
			"revoke all on function public.get_lease_ledger(uuid) from public, anon, authenticated; grant execute on function public.get_lease_ledger(uuid) to authenticated;",
		);
		expect(statements).not.toMatch(/drop function[^;]*get_lease_ledger/i);
	});
});

describe("start_lease_ledger: one overload, production's ACL, every refusal", () => {
	const body = onlyBody(migration, "start_lease_ledger");
	const flat = code(body);

	it("is dropped and created once, with a default on each new argument", () => {
		const drop = `drop function if exists public.start_lease_ledger(${OLD_IDENTITY});`;
		const create =
			"create function public.start_lease_ledger( p_lease_id uuid, p_start_date date, p_opening_balance numeric, p_balance_includes_month_rent boolean default false, p_first_month_rent numeric default null ) returns void language plpgsql security definer set search_path to 'public'";
		expect(statements.split(drop)).toHaveLength(2);
		expect(statements.split(create)).toHaveLength(2);
		expect(statements.indexOf(drop)).toBeLessThan(statements.indexOf(create));
		// One definition, and never CREATE OR REPLACE: with a new argument list
		// that would add an overload beside the three-argument function.
		expect(
			statements.match(
				/create\s+(?:or\s+replace\s+)?function\s+public\.start_lease_ledger\s*\(/gi,
			),
		).toHaveLength(1);
		expect(statements).not.toMatch(
			/create or replace function public\.start_lease_ledger/i,
		);
	});

	it("restates production's ACL on the new signature", () => {
		expect(statements).toContain(
			`revoke all on function public.start_lease_ledger(${NEW_IDENTITY}) from public, anon, authenticated, service_role; grant execute on function public.start_lease_ledger(${NEW_IDENTITY}) to authenticated;`,
		);
		const grants = statements.match(/grant [^;]*;/gi) ?? [];
		expect(grants).toEqual([
			"grant execute on function public.get_lease_ledger(uuid) to authenticated;",
			`grant execute on function public.start_lease_ledger(${NEW_IDENTITY}) to authenticated;`,
		]);
		expect(
			statements.indexOf("create function public.start_lease_ledger("),
		).toBeLessThan(
			statements.indexOf(
				`revoke all on function public.start_lease_ledger(${NEW_IDENTITY})`,
			),
		);
	});

	it("keeps production's statements in production's order", () => {
		const order = [
			"v_owner uuid := (select auth.uid());",
			"perform public.assert_owner_can_write();",
			"where l.id = p_lease_id and l.owner_user_id = v_owner for update;",
			"raise exception 'Access denied' using errcode = '42501';",
			"update public.leases set ledger_start_date = p_start_date where id = p_lease_id and owner_user_id = v_owner;",
			"p_lease_id, v_owner, 'opening', v_opening, p_start_date, p_start_date, 'Opening balance' );",
			"perform public.generate_lease_rent_charges(p_lease_id); end;",
		].map((text) => flat.indexOf(text));
		expect(order.every((at) => at >= 0)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
	});

	it("refuses a second start while an opening line is not voided", () => {
		expect(flat).toContain(
			"if exists ( select 1 from public.rent_charges c where c.lease_id = p_lease_id and c.type = 'opening' and c.reverses_id is null and not exists ( select 1 from public.rent_charges v where v.reverses_id = c.id ) ) then raise exception 'Rent tracking has already started for this lease. Reverse its opening balance before starting again.' using errcode = '22023';",
		);
	});

	it("records the tracking month's rent only under every P1-10 condition", () => {
		const block = flat.slice(
			flat.indexOf("if p_balance_includes_month_rent then"),
			flat.indexOf("if p_first_month_rent is not null then"),
		);
		for (const clause of [
			"v_month := date_trunc('month', p_start_date)::date;",
			"v_due := v_month + ( least( v_lease.payment_day, extract(day from (v_month + interval '1 month' - interval '1 day'))::int ) - 1 );",
			"if (v_due < p_start_date) is not true then raise exception",
			"if (v_due >= v_lease.start_date and (v_lease.end_date is null or v_lease.end_date >= v_month)) is not true then raise exception",
			`if (v_lease.lease_status in ${CHARGED_STATUSES}) is not true then raise exception`,
			"if (p_opening_balance >= v_lease.rent_amount) is not true then raise exception",
			`p_lease_id, v_owner, 'rent', v_lease.rent_amount::numeric(10,2), v_month, v_due, 'Monthly rent' ) ${ARBITER};`,
			"get diagnostics v_rows = row_count; if v_rows = 0 then raise exception",
			"v_opening := p_opening_balance - v_lease.rent_amount;",
		]) {
			expect(block).toContain(clause);
		}
		expect(block.match(/using errcode = '22023'/g)).toHaveLength(5);
	});

	it("adds a prorated first month only under every P1-2 condition", () => {
		const block = flat.slice(
			flat.indexOf("if p_first_month_rent is not null then"),
			flat.indexOf("update public.leases"),
		);
		for (const clause of [
			"v_first_month := date_trunc('month', v_lease.start_date)::date;",
			"if (round(p_first_month_rent, 2) > 0 and round(p_first_month_rent, 2) <= v_lease.rent_amount) is not true then raise exception",
			`if (v_first_month = date_trunc('month', p_start_date)::date and v_lease.start_date >= p_start_date and v_first_month + ( least( v_lease.payment_day, extract(day from (v_first_month + interval '1 month' - interval '1 day'))::int ) - 1 ) < v_lease.start_date and v_lease.lease_status in ${CHARGED_STATUSES}) is not true then raise exception`,
			`p_lease_id, v_owner, 'rent', round(p_first_month_rent, 2), v_first_month, v_lease.start_date, 'Prorated rent' ) ${ARBITER};`,
			"get diagnostics v_rows = row_count; if v_rows = 0 then raise exception",
		]) {
			expect(block).toContain(clause);
		}
		expect(block.match(/using errcode = '22023'/g)).toHaveLength(3);
	});

	it("reads no server clock: the owner's dates decide", () => {
		expect(flat).not.toMatch(/current_date|now\(\)|current_timestamp/i);
	});

	it("the rollback drops the new signature and restores the old one with its ACL", () => {
		const flatRollback = code(rollback);
		const drop = `drop function if exists public.start_lease_ledger(${NEW_IDENTITY});`;
		const create =
			"create function public.start_lease_ledger(p_lease_id uuid, p_start_date date, p_opening_balance numeric) returns void";
		expect(flatRollback.split(drop)).toHaveLength(2);
		expect(flatRollback.indexOf(drop)).toBeLessThan(
			flatRollback.indexOf(create),
		);
		expect(flatRollback).toContain(
			`revoke all on function public.start_lease_ledger(${OLD_IDENTITY}) from public, anon, authenticated, service_role; grant execute on function public.start_lease_ledger(${OLD_IDENTITY}) to authenticated;`,
		);
		expect(flatRollback.match(/grant [^;]*;/gi)).toEqual([
			"grant execute on function public.get_lease_ledger(uuid) to authenticated;",
			`grant execute on function public.start_lease_ledger(${OLD_IDENTITY}) to authenticated;`,
		]);
	});
});

describe("the client mirror charges the statuses the SQL charges", () => {
	it("tracking-start.ts lists the generator's lease statuses", () => {
		const generator = onlyBody(migration, "generate_lease_rent_charges");
		expect(code(generator)).toContain(`l.lease_status in ${CHARGED_STATUSES}`);
		const helper = readFileSync(
			join(process.cwd(), "src/lib/ledger/tracking-start.ts"),
			"utf8",
		);
		const listed = /CHARGED_STATUSES[^=]*= new Set\(\[([\s\S]*?)\]\)/.exec(
			helper,
		)?.[1];
		expect(listed).toBeTruthy();
		const statuses = [...(listed ?? "").matchAll(/"([a-z_]+)"/g)].map(
			(match) => match[1],
		);
		expect(`(${statuses.map((s) => `'${s}'`).join(",")})`).toBe(
			CHARGED_STATUSES,
		);
	});
});
