/**
 * `*_summary_notice_and_kept_esign_sends.sql`, read as text: no notification
 * type is lost, the trigger function is closed to clients, and the rollback
 * restores what was there.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
const NAME = "_summary_notice_and_kept_esign_sends";

function fileText(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8")
		.replace(/^\s*--.*$/gm, "")
		.replace(/\s+/g, " ")
		.trim();
}

const sql = fileText(DIR, `${NAME}.sql`);
const rollback = fileText(join(DIR, "rollbacks"), `${NAME}.rollback.sql`);
const before = fileText(DIR, "_key_date_reminders.sql");

const types = (text: string) =>
	[
		...(
			/notification_type = any \(array\[(.*?)\]/.exec(text)?.[1] ?? ""
		).matchAll(/'(\w+)'/g),
	].map((match) => match[1]);

describe("monthly summary notification and kept e-sign sends", () => {
	it("adds monthly_summary and keeps every type there was", () => {
		expect(types(before)).toContain("rent_late");
		expect(types(sql)).toEqual([...types(before), "monthly_summary"]);
		expect(types(rollback)).toEqual(types(before));
	});

	it("notifies once, when a summary turns sent", () => {
		expect(sql).toContain(
			"when (old.status is distinct from 'sent' and new.status = 'sent')",
		);
		expect(sql).toContain(
			"revoke all on function public.notify_owner_digest_sent() from public, anon, authenticated;",
		);
	});

	it("keeps a send whose lease is deleted", () => {
		expect(sql).toContain("references public.leases (id) on delete set null");
		expect(sql).not.toContain("on delete cascade");
		expect(rollback).toContain(
			"references public.leases (id) on delete cascade",
		);
	});
});
