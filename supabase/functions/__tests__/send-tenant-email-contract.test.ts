/**
 * `send-tenant-email` as source text, since CI does not run the Deno test
 * (`supabase/functions/tests/send-tenant-email-test.ts`): the order of its
 * refusals, the record before the send, and its registration.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const CODE = readFileSync(
	"supabase/functions/send-tenant-email/index.ts",
	"utf8",
)
	.replace(/\/\*[\s\S]*?\*\//g, "")
	.replace(/^[ \t]*\/\/.*$/gm, "");

const STEPS = [
	"validateBearerAuth(req, supabase)",
	"tenant.owner_user_id !== user.id",
	"checkTierEntitlement(req",
	"SINGLE_EMAIL_RE.test(tenantEmail)",
	'"is_notification_suppressed"',
	'.from("email_suppressions")',
	"rateLimit(req",
	'.insert({',
	"sendEmail({",
];

/** The steps of `code` that are missing or run before the one above them. */
function outOfOrder(code: string): string[] {
	const handler = code.slice(code.indexOf("function handleRequest("));
	const at = STEPS.map((step) => handler.indexOf(step));
	return STEPS.filter(
		(_, i) => (at[i] ?? -1) < 0 || (i > 0 && (at[i] ?? 0) < (at[i - 1] ?? 0)),
	);
}

describe("send-tenant-email", () => {
	it("refuses before it records, and records before it sends", () => {
		expect(outOfOrder(CODE)).toEqual([]);
		expect(outOfOrder(CODE.replace("rateLimit(req", "skip("))).toEqual([
			"rateLimit(req",
		]);
	});

	it("replies go to the owner, and one message is one Resend send", () => {
		expect(CODE).toContain("replyTo: ownerEmail");
		expect(CODE).toContain("idempotencyKey: `tenant-email-${input.messageId}`");
	});

	it("never reads as TenantFlow's own message", () => {
		expect(CODE).toContain("fromLandlord: true");
		expect(CODE).toContain("fromPerson: true");
		expect(CODE).not.toContain("full_name");
		expect(CODE.indexOf("written by a landlord who uses TenantFlow, not by TenantFlow")).toBeLessThan(
			CODE.indexOf("...paragraphs"),
		);
	});

	it("is registered with verify_jwt off in both places", () => {
		expect(readFileSync("supabase/config.toml", "utf8")).toContain(
			'[functions.send-tenant-email]\nverify_jwt = false\nimport_map = "./functions/deno.json"',
		);
		expect(
			readFileSync("scripts/deploy-edge-functions.ts", "utf8"),
		).toContain(
			'{ slug: "send-tenant-email", entrypoint: "index.ts", verify_jwt: false }',
		);
	});
});
