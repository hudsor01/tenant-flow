/**
 * `*_key_date_reminders.sql` (phase 69), read as text: who may run it, that no
 * notification type is lost, and that SQL names a date as the screens do.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KEY_DATE_KIND_LABELS } from "#components/key-dates/key-date-labels";

const DIR = join(process.cwd(), "supabase/migrations");

function fileText(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8")
		.replace(/^\s*--.*$/gm, "")
		.replace(/\s+/g, " ")
		.trim();
}

const sql = fileText(DIR, "_key_date_reminders.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_key_date_reminders.rollback.sql",
);

const types = (text: string) =>
	[
		...(
			/notification_type = any \(array\[(.*?)\]/.exec(text)?.[1] ?? ""
		).matchAll(/'(\w+)'/g),
	].map((match) => match[1]);

function openToClients(text: string): string[] {
	return [
		"revoke all on table public.property_key_date_reminders from anon, authenticated;",
		"alter table public.property_key_date_reminders enable row level security;",
		"revoke all on function public.queue_key_date_reminders(uuid) from public, anon, authenticated;",
		"revoke all on function public.claim_key_date_reminders(integer, uuid) from public, anon, authenticated;",
		"revoke all on function public.property_key_date_name(text, text) from public, anon, authenticated;",
	].filter((clause) => !text.includes(clause));
}

describe("key date reminders migration", () => {
	it("gives no client role the table or its functions", () => {
		expect(openToClients(sql)).toEqual([]);
		expect(
			openToClients(
				sql.replace(/revoke all on function public\.queue.*?;/, ""),
			),
		).toHaveLength(1);
	});

	it("adds key_date_due and keeps every type there was", () => {
		expect(types(rollback)).toContain("rent_late");
		expect(types(sql)).toEqual([...types(rollback), "key_date_due"]);
	});

	it("names each kind as the screens do", () => {
		const named = Object.fromEntries(
			[...sql.matchAll(/when '(\w+)' then '([^']+)'/g)].map(
				([, kind, name]) => [kind, name],
			),
		);
		const { other, ...rest } = KEY_DATE_KIND_LABELS;
		expect(named).toEqual(rest);
		expect(sql).toContain(`else '${other}' end)`);
	});

	it("schedules one queue run a day and unschedules it on rollback", () => {
		expect(sql).toContain(
			"cron.schedule('queue-key-date-reminders', '25 6 * * *', $$select public.queue_key_date_reminders()$$)",
		);
		expect(rollback).toContain("cron.unschedule('queue-key-date-reminders')");
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
