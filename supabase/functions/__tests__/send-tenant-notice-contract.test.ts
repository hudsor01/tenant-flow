/**
 * `send-tenant-notice` source contract (66.5-12, ROLL-03, D-19, D-20, D-26).
 *
 * WHAT THIS FILE PROVES. Properties a read of the source text can establish:
 * the caller comes from the Bearer token and the owner id only ever from that
 * user; the ownership reads (lease, then document), the paid-email gate, the
 * tenant and owner address checks, both suppression layers, the already-sent
 * check, the storage download and its byte check, the per-owner daily limiter
 * (after every refusal, so a refused request uses up no send), the send
 * record and the send run in that order; a lease miss and a document miss
 * answer different 404 codes; the document read is scoped to the owner, the
 * lease, a PDF of at most 2 MB and the lease's own storage folder; the body's
 * rentIsLate is required and names the subject, the layout title and the
 * attachment; every send carries Reply-To and the per-notice idempotency key
 * and sets no timeout, so it waits for Resend's answer; no response body
 * carries an error message; and a failed read whose request URL carries the
 * tenant's address or a stored file name reaches the logs only as a fixed
 * Error. It also pins the config.toml block and the deploy entry.
 *
 * WHAT IT DOES NOT PROVE. It never runs the function: the function imports
 * `../_shared/*.ts` with Deno extensions and calls `Deno.serve`, so Vitest
 * cannot import it. The behaviour (401, 400, 429, both 404s, 402, 422, 409,
 * 502, the S8 copy, its naming and its escaping) is run in-process by the
 * Deno test `supabase/functions/tests/send-tenant-notice-test.ts`, by hand.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readRepoSource(relativePath: string): string {
	return readFileSync(
		fileURLToPath(new URL(relativePath, import.meta.url)),
		"utf8",
	);
}

/** Comments name what the code must not do; assertions run on code only. */
function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/^[ \t]*\/\/.*$/gm, "");
}

const RAW = readRepoSource("../send-tenant-notice/index.ts");
const CODE = stripComments(RAW);
const CONFIG = readRepoSource("../../config.toml");
const DEPLOY = readRepoSource("../../../scripts/deploy-edge-functions.ts");

/** The request handler's body, where the order of the steps is decided. */
function handlerOf(code: string): string {
	const at = code.indexOf("export async function handleRequest(");
	return at === -1 ? "" : code.slice(at);
}

/** A named helper's body: from its declaration to the next top-level declaration. */
function functionBody(code: string, name: string): string {
	const at = code.search(new RegExp(`\\nasync function ${name}\\(`));
	if (at === -1) return "";
	const rest = code.slice(at + 1);
	const next = rest.slice(1).search(/\n(?:export )?(?:async )?function |\nconst |\ninterface /);
	return next === -1 ? rest : rest.slice(0, next + 1);
}

/** The handler steps, in the order they must run. */
const STEPS: ReadonlyArray<readonly [string, RegExp]> = [
	["validateBearerAuth", /validateBearerAuth\(req, supabase\)/],
	["loadOwnedLease", /loadOwnedLease\(supabase, input\.leaseId, user\.id\)/],
	["documents query", /loadNoticeDocument\(/],
	["checkTierEntitlement", /checkTierEntitlement\(req, supabase, user\.id, \{/],
	["tenant address check", /SINGLE_EMAIL_RE\.test\(tenantEmail\)/],
	["owner address check", /SINGLE_EMAIL_RE\.test\(ownerEmail\)/],
	["is_notification_suppressed", /"is_notification_suppressed"/],
	["email_suppressions", /\.from\("email_suppressions"\)/],
	["prior send", /\.eq\("email_status", "sent"\)/],
	["storage download", /\.download\(doc\.filePath\)/],
	["byte check", /magic !== "%PDF-"/],
	["rateLimit", /rateLimit\(req, \{/],
	["tenant_notices insert", /\.from\("tenant_notices"\)\s*\.insert\(/],
	["sendEmail", /sendEmail\(\{/],
];

/** Null when every step is present once, in order; otherwise the violation. */
function orderViolation(code: string): string | null {
	const handler = handlerOf(code);
	if (handler === "") return "no handleRequest";
	let last = -1;
	let lastName = "";
	for (const [name, pattern] of STEPS) {
		const global = new RegExp(pattern.source, "g");
		const hits = [...handler.matchAll(global)];
		if (hits.length === 0) return `no ${name}`;
		if (hits.length > 1) return `more than one ${name}`;
		const at = hits[0]?.index ?? -1;
		if (at < last) return `${name} before ${lastName}`;
		last = at;
		lastName = name;
	}
	return null;
}

/** Null when the storage folder check guards the document before any download or send. */
function folderCheckViolation(code: string): string | null {
	const loader = functionBody(code, "loadNoticeDocument");
	if (!/isInStorageFolder\(data\.file_path, "lease", leaseId\)/.test(loader)) {
		return "the document loader does not check the lease folder";
	}
	const handler = handlerOf(code);
	const load = handler.indexOf("loadNoticeDocument(");
	const send = handler.indexOf("sendEmail(");
	const download = handler.indexOf(".download(");
	if (load === -1) return "the handler does not load the document";
	if (send !== -1 && send < load) return "sendEmail before isInStorageFolder";
	if (download !== -1 && download < load) return "download before isInStorageFolder";
	return null;
}

/** Each `<callee>` call's argument list, delimiter-balanced. */
function callArgs(code: string, callee: string): string[] {
	const calls: string[] = [];
	let at = code.indexOf(callee);
	while (at !== -1) {
		const open = at + callee.length - 1;
		let depth = 0;
		for (let i = open; i < code.length; i += 1) {
			if (code[i] === "(") depth += 1;
			else if (code[i] === ")") {
				depth -= 1;
				if (depth === 0) {
					calls.push(code.slice(open, i + 1));
					break;
				}
			}
		}
		at = code.indexOf(callee, open);
	}
	return calls;
}

function responseBodies(code: string): string[] {
	return callArgs(code, "new Response(");
}

/** Every log, console or Sentry call's arguments: the places PII must never reach. */
function logCalls(code: string): string[] {
	return [
		"logEvent(",
		"captureWebhookError(",
		"errorResponse(",
		"console.log(",
		"console.warn(",
		"console.error(",
	].flatMap((callee) => callArgs(code, callee));
}

const PII_IN_LOG = /tenantEmail|ownerEmail|lookupEmail|ownerName|tenantName|full_name|\.email\b|filePath|file_path/;

/**
 * The errors of the reads whose request URL carries PII: the email_suppressions
 * lookup (the tenant's address) and the storage download (the stored file
 * name, which can hold a person's name). A failed request's error can quote
 * its URL, so neither may reach a log call raw; reading its `code` or
 * `status` into a fixed Error is allowed.
 */
const URL_PII_ERRORS = ["bouncedError", "downloadError"] as const;

/** Null when no such error reaches a log call raw; otherwise the first one that does. */
function rawUrlErrorInLog(code: string): string | null {
	for (const call of logCalls(code)) {
		for (const name of URL_PII_ERRORS) {
			if (new RegExp(`\\b${name}\\b(?!\\.(?:code|status)\\b)`).test(call)) {
				return `${name} reaches a log raw`;
			}
		}
	}
	return null;
}

/** The email_suppressions lookup's fixed Error, as the handler builds it. */
const BOUNCED_FIXED_ERROR =
	/new Error\(\s*`email_suppressions lookup failed\$\{bouncedError\.code \? ` \(\$\{bouncedError\.code\}\)` : ""\}`,\s*\)/;

/** True when the send passes sendEmail a timeoutMs, which aborts it before Resend answers. */
function sendSetsTimeout(code: string): boolean {
	return callArgs(code, "sendEmail(").some((args) => /\btimeoutMs\b/.test(args));
}

/** A `config.toml` block: from its header to the next line-initial `[`. */
function tomlBlock(source: string, header: string): string {
	const at = source.indexOf(`${header}\n`);
	if (at === -1) return "";
	const after = source.slice(at + header.length + 1);
	const next = after.search(/^\[/m);
	return next === -1 ? after : after.slice(0, next);
}

/** Where the limiter's refusal line ends in `handler`. */
function limiterEnd(handler: string): number {
	const line = "if (limited) return limited;";
	const at = handler.indexOf(line);
	return at === -1 ? -1 : at + line.length;
}

/** `handler` with [start, end) moved to just after the limiter's refusal. */
function moveBelowLimiter(handler: string, start: number, end: number): string {
	const limitEnd = limiterEnd(handler);
	expect(start).toBeGreaterThan(-1);
	expect(end).toBeGreaterThan(start);
	expect(limitEnd).toBeGreaterThan(end);
	return (
		handler.slice(0, start) +
		handler.slice(end, limitEnd) +
		"\n" +
		handler.slice(start, end) +
		handler.slice(limitEnd)
	);
}

describe("send-tenant-notice runs its checks in order", () => {
	it("authenticates, checks ownership, gates, checks both addresses and suppression, refuses a month already emailed, downloads and checks the bytes, limits, records, sends", () => {
		expect(orderViolation(CODE)).toBeNull();
	});

	it("catches a planted limiter that counts requests before the refusals", () => {
		const handler = handlerOf(CODE);
		const limitStart = handler.indexOf("const limited = await rateLimit");
		const limitEnd = limiterEnd(handler);
		const leaseStart = handler.indexOf("const lease = await loadOwnedLease");
		expect(leaseStart).toBeGreaterThan(-1);
		expect(limitStart).toBeGreaterThan(leaseStart);
		const planted =
			handler.slice(0, leaseStart) +
			handler.slice(limitStart, limitEnd) +
			"\n" +
			handler.slice(leaseStart, limitStart) +
			handler.slice(limitEnd);
		expect(orderViolation(planted)).toBe("rateLimit before byte check");
	});

	it("catches a planted byte check moved below the limiter", () => {
		const handler = handlerOf(CODE);
		const start = handler.indexOf("const bytes = new Uint8Array");
		const refusal = handler.indexOf('return codeResponse(req, 422, "invalid_document");');
		const end = handler.indexOf("}", refusal) + 1;
		expect(refusal).toBeGreaterThan(start);
		expect(orderViolation(moveBelowLimiter(handler, start, end))).toBe(
			"rateLimit before byte check",
		);
	});

	it("catches a planted already-sent check moved below the limiter", () => {
		const handler = handlerOf(CODE);
		const start = handler.indexOf("const { data: prior, error: priorError }");
		const refusal = handler.indexOf('codeResponse(req, 409, "already_sent",');
		const end = handler.indexOf("}", handler.indexOf("});", refusal) + 3) + 1;
		expect(refusal).toBeGreaterThan(start);
		expect(orderViolation(moveBelowLimiter(handler, start, end))).toBe(
			"storage download before prior send",
		);
	});

	it("catches a planted source without the is_notification_suppressed layer", () => {
		const planted = CODE.replace('"is_notification_suppressed"', '"noop"');
		expect(planted).not.toBe(CODE);
		expect(orderViolation(planted)).toBe("no is_notification_suppressed");
	});

	it("catches a planted source that gates before the ownership checks", () => {
		const handler = handlerOf(CODE);
		const gateStart = handler.indexOf("const entitlementBlock");
		const gateEnd = handler.indexOf("if (entitlementBlock) return entitlementBlock;");
		const leaseStart = handler.indexOf("const lease = await loadOwnedLease");
		expect(leaseStart).toBeGreaterThan(-1);
		expect(gateStart).toBeGreaterThan(leaseStart);
		const gate = handler.slice(gateStart, gateEnd);
		const planted =
			handler.slice(0, leaseStart) +
			gate +
			handler.slice(leaseStart, gateStart) +
			handler.slice(gateEnd);
		expect(orderViolation(planted)).toBe(
			"checkTierEntitlement before documents query",
		);
	});

	it("keeps the service-role download inside the lease's own folder", () => {
		expect(folderCheckViolation(CODE)).toBeNull();
		expect(CODE).toContain('.from(DOCUMENT_BUCKET)');
		expect(CODE).toContain('const DOCUMENT_BUCKET = "tenant-documents";');
	});

	it("catches a planted source that sends before the folder check", () => {
		const handler = handlerOf(CODE);
		const sendStart = handler.indexOf("const result = await sendEmail(");
		const sendEnd = handler.indexOf("if (!result.success)");
		const docStart = handler.indexOf("const doc = await loadNoticeDocument(");
		expect(docStart).toBeGreaterThan(-1);
		expect(sendStart).toBeGreaterThan(docStart);
		const planted =
			handler.slice(0, docStart) +
			handler.slice(sendStart, sendEnd) +
			handler.slice(docStart, sendStart) +
			handler.slice(sendEnd);
		const code = CODE.slice(0, CODE.indexOf("export async function handleRequest(")) + planted;
		expect(folderCheckViolation(code)).toBe("sendEmail before isInStorageFolder");
	});
});

describe("send-tenant-notice scopes every read to the caller", () => {
	it("reads the caller from the Bearer token and limits 20 send attempts per owner per day", () => {
		expect(CODE).toContain("const { user } = auth;");
		expect(CODE).toMatch(
			/rateLimit\(req, \{\s*maxRequests: 20,\s*windowMs: (?:86_400_000|86400000),\s*prefix: "tenant-notice-email",\s*identifier: user\.id,\s*\}\)/,
		);
		expect(CODE).toContain("if (limited) return limited;");
	});

	it("takes owner_user_id only from the authenticated user", () => {
		const uses = CODE.match(/owner_user_id[^\n]*/g) ?? [];
		expect(uses.length).toBeGreaterThan(0);
		for (const use of uses) {
			expect(use).toMatch(
				/^owner_user_id(?:, primary_tenant_id| !== userId|", user(?:Id|\.id)\)|: user\.id,)/,
			);
		}
		expect(CODE).not.toMatch(/body\.owner_user_id|raw\.owner_user_id|input\.owner/);
		expect(CODE).toContain(
			"const { leaseId, documentId, periodMonth, totalOwed, rentIsLate, resend } = body;",
		);
	});

	it("refuses a body whose rentIsLate is missing or not a boolean", () => {
		const at = CODE.indexOf("\nfunction parseNoticeRequest(");
		expect(at).toBeGreaterThan(-1);
		const parser = CODE.slice(at, CODE.indexOf("\n}\n", at));
		expect(parser).toContain('if (typeof rentIsLate !== "boolean") return null;');
	});

	it("loads the lease by id and compares the owner after the read", () => {
		const loader = functionBody(CODE, "loadOwnedLease");
		expect(loader).toContain('.eq("id", leaseId)');
		expect(loader).toContain("data.owner_user_id !== userId");
		expect(loader).toContain("tenants:primary_tenant_id");
	});

	it("answers a lease miss with lease_not_found and a document miss with not_found", () => {
		expect(CODE).toContain(
			'if (!lease) return codeResponse(req, 404, "lease_not_found");',
		);
		expect(CODE).toContain('if (!doc) return codeResponse(req, 404, "not_found");');
		expect(CODE.match(/codeResponse\(req, 404, /g)).toHaveLength(2);
	});

	it("loads the document by owner, lease, PDF type and size", () => {
		const loader = functionBody(CODE, "loadNoticeDocument");
		expect(loader).toContain('.from("documents")');
		expect(loader).toContain('.eq("owner_user_id", userId)');
		expect(loader).toContain('.eq("entity_type", "lease")');
		expect(loader).toContain('.eq("entity_id", leaseId)');
		expect(loader).toContain('.eq("mime_type", "application/pdf")');
		expect(loader).toContain('.lte("file_size", MAX_PDF_BYTES)');
		expect(CODE).toMatch(/const MAX_PDF_BYTES = (?:2_097_152|2097152);/);
		expect(CODE).toContain('magic !== "%PDF-"');
	});

	it("gates the email on Growth or Max with the tenant_notice feature", () => {
		expect(CODE).toMatch(
			/checkTierEntitlement\(req, supabase, user\.id, \{\s*feature: "tenant_notice",\s*upgrade_source: "tenant_notice_gate",\s*entitled_plans: GROWTH_AND_MAX_PLANS,\s*\}\)/,
		);
		expect(CODE).toContain("if (entitlementBlock) return entitlementBlock;");
	});

	it("refuses on a suppression lookup error instead of sending", () => {
		expect(CODE).toMatch(
			/if \(suppressedError\) \{\s*return errorResponse\(req, 500, suppressedError,/,
		);
		expect(CODE).toMatch(
			new RegExp(
				`if \\(bouncedError\\) \\{\\s*return errorResponse\\(\\s*req,\\s*500,\\s*${BOUNCED_FIXED_ERROR.source},`,
			),
		);
	});
});

describe("send-tenant-notice sends once per notice, as the owner", () => {
	it("sets Reply-To, the per-notice idempotency key, the attachment name and the tag", () => {
		expect(CODE.match(/sendEmail\(/g)).toHaveLength(1);
		expect(CODE).toContain("replyTo: ownerEmail,");
		expect(CODE).toContain("idempotencyKey: `tenant-notice-${noticeId}`,");
		expect(CODE).toContain(
			"filename: `${fileBase}-${periodLabel(input.periodMonth)}.pdf`,",
		);
		expect(CODE).toContain(
			'tags: [{ name: "type", value: "tenant_notice_late_rent" }],',
		);
		expect(CODE).toContain("subject: `${noticeTitle} from ${ownerName}`,");
	});

	it("names the subject, the layout title and the attachment by rentIsLate", () => {
		expect(CODE).toContain(
			'const noticeTitle = input.rentIsLate ? "Late rent notice" : "Unpaid balance notice";',
		);
		expect(CODE).toContain(
			'const fileBase = input.rentIsLate ? "late-rent-notice" : "unpaid-balance-notice";',
		);
		expect(CODE).toContain("title: noticeTitle,");
		expect(CODE).toMatch(
			/wrapEmailLayout\(body, \{\s*preheader: summary,\s*title: params\.title,\s*\}\)/,
		);
	});

	it("waits for Resend's answer: its send sets no timeout", () => {
		expect(callArgs(CODE, "sendEmail(")).toHaveLength(1);
		expect(sendSetsTimeout(CODE)).toBe(false);
	});

	it("catches a planted send that sets a timeout", () => {
		const planted = CODE.replace(
			"idempotencyKey: `tenant-notice-${noticeId}`,",
			"idempotencyKey: `tenant-notice-${noticeId}`,\n\t\t\ttimeoutMs: 15_000,",
		);
		expect(planted).not.toBe(CODE);
		expect(sendSetsTimeout(planted)).toBe(true);
	});

	it("refuses an already-emailed month unless the owner asks to resend", () => {
		expect(CODE).toMatch(/if \(isRecord\(latest\) && !input\.resend\) \{/);
		expect(CODE).toContain('.eq("email_status", "sent")');
		expect(CODE).toContain('codeResponse(req, 409, "already_sent",');
	});

	it("records every attempt: pending, then sent or failed", () => {
		expect(CODE).toContain('email_status: "pending",');
		expect(CODE).toMatch(/email_status: "sent",\s*emailed_at: emailedAt,\s*resend_message_id: result\.id,/);
		// The record is written only once the document passed, so the one
		// failed stamp is the send's own failure: Resend refused it, or the
		// request got no answer (it may have been delivered).
		expect(CODE.match(/email_status: "failed"/g)?.length).toBe(1);
	});
});

describe("send-tenant-notice leaks nothing", () => {
	it("answers errors with fixed codes or errorResponse and never puts an error message in a body", () => {
		expect(CODE).toContain("errorResponse(req, 500, err, { action: \"send-tenant-notice\" })");
		const bodies = responseBodies(CODE);
		expect(bodies.length).toBeGreaterThanOrEqual(3);
		for (const body of bodies) {
			expect(body).not.toMatch(/\.message|\berr\b|Error\b/);
		}
		expect(CODE).not.toMatch(/err\.message|error\.message/);
	});

	it("catches a planted body that echoes an error message", () => {
		const planted = CODE.replace(
			'JSON.stringify({ error: "An error occurred", code, ...extra })',
			"JSON.stringify({ error: err.message, code })",
		);
		expect(planted).not.toBe(CODE);
		expect(responseBodies(planted).some((body) => /\.message/.test(body))).toBe(
			true,
		);
	});

	it("logs ids only", () => {
		const calls = logCalls(CODE);
		expect(calls.length).toBeGreaterThanOrEqual(8);
		for (const call of calls) {
			expect(call).not.toMatch(PII_IN_LOG);
		}
	});

	it("logs a fixed Error, never the raw error, for a failed read whose URL carries PII", () => {
		expect(rawUrlErrorInLog(CODE)).toBeNull();
		expect(CODE).toMatch(BOUNCED_FIXED_ERROR);
		expect(CODE).toContain("return errorResponse(req, 500, new Error(failure), {");
	});

	it.each([
		["the email_suppressions error", BOUNCED_FIXED_ERROR, "bouncedError", "bouncedError reaches a log raw"],
		["the download error", "new Error(failure)", "downloadError ?? new Error(failure)", "downloadError reaches a log raw"],
		[
			"the download error to the console",
			"return errorResponse(req, 500, new Error(failure), {",
			"console.error(downloadError);\n\t\t\treturn errorResponse(req, 500, new Error(failure), {",
			"downloadError reaches a log raw",
		],
	])("catches a planted log of %s, raw", (_, fixed, raw, expected) => {
		const planted = CODE.replace(fixed, raw);
		expect(planted).not.toBe(CODE);
		expect(rawUrlErrorInLog(planted)).toBe(expected);
	});

	describe("sendEmail, which every send goes through", () => {
		const RESEND = stripComments(
			readRepoSource("../_shared/resend.ts"),
		);
		/** The recipient, the subject (the owner's name), or Resend's error
		 *  text (which can quote the request). */
		const SEND_PII = /params\.(to|subject|html|replyTo)\b|\.text\(\)|\.message\b/;

		/** Its log calls, and the error text it hands back to callers that log it. */
		function sendEmailOutputs(code: string): string[] {
			return [
				...callArgs(code, "captureWebhookError("),
				...code.match(/error: `[^`]*`/g) ?? [],
				...code.match(/const error = `[^`]*`/g) ?? [],
			];
		}

		it("logs and returns the status and Resend's error name only", () => {
			const outputs = sendEmailOutputs(RESEND);
			expect(outputs.length).toBeGreaterThanOrEqual(4);
			for (const output of outputs) {
				expect(output).not.toMatch(SEND_PII);
			}
		});

		/** Every `error:` value sendEmail returns: a fixed string literal, or
		 *  the `error` status line checked above, never a variable that could
		 *  carry thrown or provider text. */
		function returnedErrorValues(code: string): string[] {
			return [...code.matchAll(/\berror:\s*([^,}\n]+)/g)]
				.map((m) => (m[1] ?? "").trim())
				// The SendEmailResult type's own `error: string` field.
				.filter((value) => !value.startsWith("string"));
		}

		it("returns a fixed error string or the status line, nothing else", () => {
			const values = returnedErrorValues(RESEND);
			expect(values.length).toBeGreaterThanOrEqual(2);
			for (const value of values) {
				expect(value).toMatch(/^"[^"]*"$|^error$/);
			}
		});

		it.each([
			["the recipients", 'params.to.join(", ")'],
			["a thrown message", "message"],
		])("catches a planted return of %s", (_, planted) => {
			const code = RESEND.replace(
				'error: "Resend request failed"',
				`error: ${planted}`,
			);
			expect(code).not.toBe(RESEND);
			expect(
				returnedErrorValues(code).some(
					(value) => !/^"[^"]*"$|^error$/.test(value),
				),
			).toBe(true);
		});

		it("catches a planted log that carries the recipients", () => {
			const planted = RESEND.replace(
				'message: "[RESEND_ERROR] Unexpected error",',
				'message: "[RESEND_ERROR] Unexpected error",\n\t\t\trecipients: params.to,',
			);
			expect(planted).not.toBe(RESEND);
			expect(sendEmailOutputs(planted).some((o) => SEND_PII.test(o))).toBe(
				true,
			);
		});

		it("catches a planted error that returns Resend's body text", () => {
			const planted = RESEND.replace(
				"const error = `Resend API error ${res.status}",
				"const error = `Resend API error ${await res.text()}",
			);
			expect(planted).not.toBe(RESEND);
			expect(sendEmailOutputs(planted).some((o) => SEND_PII.test(o))).toBe(
				true,
			);
		});
	});

	it("catches a planted log that carries the tenant's address", () => {
		const planted = CODE.replace(
			"notice_id: noticeId,\n\t\t\tlease_id: lease.id,\n\t\t});",
			"notice_id: noticeId,\n\t\t\tlease_id: lease.id,\n\t\t\tto: tenantEmail,\n\t\t});",
		);
		expect(planted).not.toBe(CODE);
		expect(logCalls(planted).some((call) => PII_IN_LOG.test(call))).toBe(true);
	});

	it("contains none of the banned rent phrases", () => {
		const source = RAW.toLowerCase();
		for (const phrase of [
			"unpaid rent",
			"pay rent",
			"collect rent",
			"rent collection",
			"online rent",
		]) {
			expect(source).not.toContain(phrase);
		}
	});
});

describe("send-tenant-notice is registered for a manual deploy", () => {
	it("config.toml has verify_jwt = false and the shared import map", () => {
		const block = tomlBlock(CONFIG, "[functions.send-tenant-notice]");
		expect(block).toMatch(/^verify_jwt = false$/m);
		expect(block).toContain('import_map = "./functions/deno.json"');
	});

	it("the deploy script lists it with verify_jwt false", () => {
		expect(DEPLOY).toContain(
			'{ slug: "send-tenant-notice", entrypoint: "index.ts", verify_jwt: false },',
		);
	});
});
