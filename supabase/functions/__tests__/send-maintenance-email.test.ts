/**
 * The owner's maintenance email: what the trigger may ask for, what the email
 * says, and that the function and the migration keep the order that makes it
 * safe. The copy leaf runs here; the function is Deno and the trigger is SQL,
 * so both are read from disk. `tests/send-maintenance-email-test.ts` (Deno)
 * drives the handler itself.
 */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	maintenanceEmailCopy,
	parseMaintenanceEvent,
} from "../_shared/maintenance-email-text";

const BODY = {
	request_id: "11111111-1111-4111-8111-111111111111",
	event: "status_changed",
	status: "in_progress",
	changed_at: "2026-12-22T20:00:00.123456+00:00",
};
const REQUEST = {
	title: "Kitchen sink leaking",
	description: "Water under the cabinet.",
	priority: "high",
	propertyName: "Bluebonnet Duplex",
	unitNumber: "B",
};

function read(relativePath: string): string {
	const fromHere = "../../../" + relativePath;
	return readFileSync(fileURLToPath(new URL(fromHere, import.meta.url)), "utf8");
}

function migration(): string {
	const dir = "supabase/migrations";
	const fromHere = "../../../" + dir;
	const file = readdirSync(fileURLToPath(new URL(fromHere, import.meta.url))).find(
		(name) => name.endsWith("_maintenance_email_from_edge_function.sql"),
	);
	if (!file) throw new Error("migration not found");
	return read(`${dir}/${file}`);
}

describe("the trigger's body", () => {
	it("is read whole", () => {
		expect(parseMaintenanceEvent(BODY)).toEqual({
			requestId: BODY.request_id,
			event: "status_changed",
			status: "in_progress",
			changedAtMs: Date.parse(BODY.changed_at),
		});
	});

	it("is refused when any part is not what the trigger sends", () => {
		for (const bad of [
			null,
			"x",
			{ ...BODY, request_id: "1" },
			{ ...BODY, event: "deleted" },
			{ ...BODY, status: "toString" },
			{ ...BODY, status: "archived" },
			{ ...BODY, changed_at: "soon" },
			{ ...BODY, changed_at: undefined },
		]) {
			expect(parseMaintenanceEvent(bad)).toBeNull();
		}
	});
});

describe("what the email says", () => {
	it("announces a new request with its place, description and priority", () => {
		expect(maintenanceEmailCopy({ event: "created", status: "open" }, REQUEST)).toMatchObject({
			subject: "New maintenance request: Kitchen sink leaking",
			heading: "New maintenance request",
			sentence: '"Kitchen sink leaking" was added at Bluebonnet Duplex, Unit B.',
			description: "Water under the cabinet.",
			priority: "High",
		});
	});

	it("names the new status, without the description again", () => {
		expect(
			maintenanceEmailCopy({ event: "status_changed", status: "in_progress" }, REQUEST),
		).toMatchObject({
			subject: "Maintenance In Progress: Kitchen sink leaking",
			sentence: '"Kitchen sink leaking" at Bluebonnet Duplex, Unit B is now In Progress.',
			description: null,
		});
	});

	it("reads without a place or a description", () => {
		const bare = { ...REQUEST, description: " ", propertyName: null, unitNumber: null };
		const copy = maintenanceEmailCopy({ event: "created", status: "open" }, bare);
		expect(copy.sentence).toBe('"Kitchen sink leaking" was added.');
		expect(copy.description).toBeNull();
	});

	it("points at the settings switch by the name the page gives it", () => {
		const { note } = maintenanceEmailCopy({ event: "created", status: "open" }, REQUEST);
		expect(note).toContain("Maintenance Requests are on in Settings > Notifications");
		expect(read("src/components/settings/notification-settings.tsx")).toMatch(
			/htmlFor="notify-maintenance">\s*Maintenance Requests\s*</,
		);
	});
});

describe("the function", () => {
	const fn = read("supabase/functions/send-maintenance-email/index.ts");

	it("checks the Bearer before any client, and the opt-outs before the send", () => {
		const order = [
			"timingSafeEqualStr(",
			"parseMaintenanceEvent(await",
			"createAdminClient)(",
			"await ownerEmailSuppression(",
			'if (decision !== "send") return',
			"await sendEmail({",
		].map((step) => fn.lastIndexOf(step));
		expect(order).not.toContain(-1);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(fn).toMatch(/ownerEmailSuppression\([\s\S]*?"maintenance",\s*\)/);
	});

	it("escapes what the owner typed", () => {
		expect(fn).toContain("emailText(escapeHtml(copy.sentence))");
		expect(fn).toContain("emailQuote(copy.description)");
		expect(read("supabase/functions/_shared/email-layout.ts")).toMatch(
			/function emailQuote[\s\S]*?\$\{escapeHtml\(text\)\}<\/p>/,
		);
	});

	it("is registered for deploy", () => {
		expect(read("scripts/deploy-edge-functions.ts")).toContain(
			'{ slug: "send-maintenance-email", entrypoint: "index.ts", verify_jwt: false }',
		);
		expect(read("supabase/config.toml")).toMatch(
			/\[functions\.send-maintenance-email\]\s*verify_jwt = false\s*import_map/,
		);
	});
});

describe("the migration", () => {
	const sql = migration();

	it("fires on a new request and a status change only, and never without a secret", () => {
		expect(sql).toMatch(
			/if tg_op = 'UPDATE' and new\.status is not distinct from old\.status then\s+return new;/,
		);
		expect(sql).toMatch(
			/if coalesce\(v_url, ''\) = '' or coalesce\(v_secret, ''\) = '' then\s+return new;/,
		);
		expect(sql).toContain("where key = 'reminders.drain_secret'");
	});

	it("replaces the n8n trigger and closes the new function to callers", () => {
		expect(sql).toContain("drop trigger trg_maintenance_notify_n8n on public.maintenance_requests;");
		expect(sql).toContain("drop function public.notify_n8n_maintenance();");
		expect(sql).toContain(
			"revoke all on function public.notify_maintenance_email() from public, anon, authenticated;",
		);
	});
});
