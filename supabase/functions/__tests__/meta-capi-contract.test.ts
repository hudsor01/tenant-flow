/**
 * `meta-capi` source contract (pre-campaign fix list P0-1).
 *
 * WHAT THIS FILE PROVES. Properties a read of the source text can establish:
 * the CORS preflight is answered first and any method but POST refused; the
 * per-IP limiter runs before the body is read and before any account lookup;
 * Global Privacy Control stops the request before the body is read; there is
 * one validateEnv call, with the function's full list; the event id is never
 * read from the body; the account lookup throws only for an auth-service
 * error, never for a missing account. The identity rule is decideRegistration's,
 * and the whole call is pinned: the body's account id and report key, the
 * admin lookup's account field for field (the creating browser's
 * ad_measurement flag and report key hash included), the user the Bearer
 * token verifies, from a token block that runs straight into the call, the
 * request's own user agent, the current time, and `timingSafeEqualStr`, the
 * one compare in the file, as the compare. One send per account per hour is
 * allowed directly after the decision's refusal, so a refused report never
 * uses it up, and a refusal there answers 204. The event is built field for
 * field from the decision, the report, the request's normalized address and
 * the current time. The access token reaches Meta only as a form field; the
 * send has its own try, so a failure is logged and still answers 204; a
 * failed reply is logged only when it is not ok; both failure logs carry
 * Meta's status, code and trace id or the error thrown, never the event, the
 * IP address or the email; and the config.toml block and the deploy entry
 * exist, naming the exception to "never identity from the body". From the
 * report check to the event, each block runs straight into the next, and the
 * code writes no dotted property of the report, the account, the decision or
 * the lookup's result (the assignments PROPERTY_WRITE matches), calls
 * neither Object.assign nor Object.defineProperty, and makes no console call
 * of its own (captureWebhookError and errorResponse do the logging). Each pinned block and joint must appear exactly once and each
 * forbidden form never, and the planted mutants below show that each pin
 * catches the edits it is there for.
 *
 * WHAT IT DOES NOT PROVE. It never runs the function: `index.ts` imports
 * `../_shared/*.ts` with Deno extensions and calls `Deno.serve`, so Vitest
 * cannot import it. The decisions, the event and the request it posts are
 * run for real in `meta-capi-event.test.ts`; the deployed function is checked
 * by the acceptance steps (Events Manager's Test Events).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** Comments name what the code must not do; assertions run on code only. */
function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/^[ \t]*\/\/.*$/gm, "");
}

// Literal paths from the repository root, where Vitest runs. (Vite rewrites a
// literal `new URL(path, import.meta.url)` into an asset URL, so not that.)
const RAW = readFileSync(
	resolve(process.cwd(), "supabase/functions/meta-capi/index.ts"),
	"utf8",
);
const CODE = stripComments(RAW);
const CONFIG = readFileSync(
	resolve(process.cwd(), "supabase/config.toml"),
	"utf8",
);
const DEPLOY = readFileSync(
	resolve(process.cwd(), "scripts/deploy-edge-functions.ts"),
	"utf8",
);

/** A `config.toml` block: from its header to the next line-initial `[`. */
function tomlBlock(source: string, header: string): string {
	const at = source.indexOf(`${header}\n`);
	if (at === -1) return "";
	const after = source.slice(at + header.length + 1);
	const next = after.search(/^\[/m);
	return next === -1 ? after : after.slice(0, next);
}

/** The comment directly above a `config.toml` block's header, as one line of text. */
function tomlComment(source: string, header: string): string {
	const lines = source.slice(0, source.indexOf(`${header}\n`)).split("\n");
	const comment: string[] = [];
	for (let i = lines.length - 2; i >= 0 && lines[i]?.startsWith("#"); i -= 1) {
		comment.unshift((lines[i] ?? "").replace(/^#\s?/, ""));
	}
	return comment.join(" ");
}

/** The function's header comment, before its first import, as one line of text. */
const HEADER = RAW.slice(0, RAW.indexOf("\nimport "))
	.split("\n")
	.map((line) => line.replace(/^\/\/\s?/, ""))
	.join(" ")
	.replace(/\s+/g, " ");

/** The index of the bracket that closes the one at `open`, or -1. */
function closingBracket(code: string, open: number): number {
	const opener = code[open];
	const closer = opener === "(" ? ")" : "}";
	let depth = 0;
	for (let i = open; i < code.length; i += 1) {
		if (code[i] === opener) depth += 1;
		else if (code[i] === closer) {
			depth -= 1;
			if (depth === 0) return i;
		}
	}
	return -1;
}

/** Each `<callee>` call's argument list, delimiter-balanced. */
function callArgs(code: string, callee: string): string[] {
	const calls: string[] = [];
	let at = code.indexOf(callee);
	while (at !== -1) {
		const open = at + callee.length - 1;
		const close = closingBracket(code, open);
		if (close !== -1) calls.push(code.slice(open, close + 1));
		at = code.indexOf(callee, open);
	}
	return calls;
}

/**
 * The innermost `try { … } catch (name) { … }` around `needle`: the try
 * block, the catch's binding and block, and the code after it; or null.
 */
function innermostTry(
	code: string,
	needle: string,
): { body: string; name: string; handler: string; after: string } | null {
	const at = code.indexOf(needle);
	if (at === -1) return null;
	let found: { body: string; name: string; handler: string; after: string } | null =
		null;
	for (const match of code.matchAll(/\btry \{/g)) {
		const open = (match.index ?? 0) + match[0].length - 1;
		if (open > at) break;
		const close = closingBracket(code, open);
		if (close < at) continue;
		const handler = code.slice(close + 1).match(/^\s*catch \((\w+)\) \{/);
		if (!handler) continue;
		const handlerOpen = close + handler[0].length;
		const handlerClose = closingBracket(code, handlerOpen);
		found = {
			body: code.slice(open + 1, close),
			name: handler[1] ?? "",
			handler: code.slice(handlerOpen + 1, handlerClose),
			after: code.slice(handlerClose + 1),
		};
	}
	return found;
}

/** The per-account limit's call, and its answer when it refuses. */
const ACCOUNT_LIMIT_CALL =
	/const accountLimited = await rateLimit\(req, \{\s*identifier: report\.userId,\s*prefix: "meta-capi-account",\s*maxRequests: 1,\s*windowMs: 3_600_000,\s*\}\);\s*if \(accountLimited\) return noContent\(req\);/;

/**
 * The per-account limit, directly after the decision's refusal, so a refused
 * report never uses up the account's one send. CODE has no comment lines, so
 * only whitespace may come between the two.
 */
const ACCOUNT_LIMIT = new RegExp(
	/if \(!decision\.send\) return noContent\(req\);\s*/.source +
		ACCOUNT_LIMIT_CALL.source,
);

/** The steps that must run in this order. */
const STEPS: ReadonlyArray<readonly [string, RegExp]> = [
	[
		"CORS preflight",
		/const optionsResponse = handleCorsOptions\(req\);\s*if \(optionsResponse\) return optionsResponse;/,
	],
	["POST only", /if \(req\.method !== "POST"\)/],
	[
		"IP limit",
		/const rateLimited = await rateLimit\(req, \{\s*maxRequests: 10,\s*windowMs: 60_000,\s*prefix: "meta-capi",\s*\}\);\s*if \(rateLimited\) return rateLimited;/,
	],
	["validateEnv", /validateEnv\(\{/],
	["GPC check", /isGpcSignal\(req\.headers\.get\("sec-gpc"\)\)/],
	["body read", /await req\.text\(\)/],
	["report validation", /readRegistrationReport\(body, env\.NEXT_PUBLIC_APP_URL\)/],
	["admin lookup", /auth\.admin\.getUserById\(/],
	["token check", /auth\.getUser\(token\)/],
	["decision", /const decision = await decideRegistration\(/],
	["account limit", ACCOUNT_LIMIT],
	["event", /buildRegistrationEvent\(\{/],
	["Meta request", /metaEventsRequest\(event, \{/],
	["send", /await fetch\(request\.url, \{/],
];

/** Null when every step is present once, in order; otherwise the violation. */
function orderViolation(code: string): string | null {
	let last = -1;
	let lastName = "";
	for (const [name, pattern] of STEPS) {
		const hits = [...code.matchAll(new RegExp(pattern.source, "g"))];
		if (hits.length === 0) return `no ${name}`;
		if (hits.length > 1) return `more than one ${name}`;
		const at = hits[0]?.index ?? -1;
		if (at < last) return `${name} before ${lastName}`;
		last = at;
		lastName = name;
	}
	return null;
}

/** The account decideRegistration is fed, field for field from the admin lookup. */
const ACCOUNT_MAPPING = [
	"id: user.id,",
	"email: user.email ?? null,",
	"createdAt: user.created_at ?? null,",
	"emailConfirmedAt: user.email_confirmed_at ?? null,",
	"adMeasurement: user.user_metadata?.ad_measurement === true,",
	"reportKeyHash: readReportKeyHash( user.user_metadata?.meta_report_key_hash, ),",
].join(" ");

/** The fields of the `account` decideRegistration is fed, whitespace collapsed, or null. */
function accountMapping(code: string): string | null {
	const match = code.match(/account: user\s*\?\s*\{([^}]*)\}\s*:\s*null,/);
	return match?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

/**
 * The account lookup: a missing account (404) is a report to drop, and any
 * other error is the auth service failing, which throws to the 500. Thrown
 * for a 404 too, a random id would answer 500 and a real one 204: an oracle
 * for which accounts exist.
 */
const LOOKUP =
	/const \{ data: found, error: lookupError \} =\s*await supabase\.auth\.admin\.getUserById\(report\.userId\);\s*if \(lookupError && lookupError\.status !== 404\) \{\s*throw new Error\(\s*`getUserById failed: HTTP \$\{lookupError\.status \?\? "unknown"\}`,\s*\);\s*\}\s*const user = found\.user;/;

/**
 * The token block, which runs straight into the decision: the only source of
 * `bearerUserId` is the user a Bearer token verifies, and nothing can sit
 * between the block and the call. CODE has no comment lines, so only
 * whitespace may come between the parts.
 */
const TOKEN =
	/const header = req\.headers\.get\("Authorization"\) \?\? "";\s*const token = header\.startsWith\("Bearer "\) \? header\.slice\(7\)\.trim\(\) : "";\s*let bearerUserId: string \| null = null;\s*if \(token\) \{\s*const \{ data \} = await supabase\.auth\.getUser\(token\);\s*bearerUserId = data\.user\?\.id \?\? null;\s*\}\s*const decision = await decideRegistration\(/;

/**
 * The whole decideRegistration call: the body's account id and report key,
 * the account (pinned field for field by ACCOUNT_MAPPING), the verified
 * token's user, the request's own user agent, the current time, and the
 * constant-time compare the leaf takes as a parameter.
 */
const DECISION =
	/const decision = await decideRegistration\(\s*\{\s*reportedUserId: report\.userId,\s*reportKey: report\.reportKey,\s*account: user\s*\?\s*\{[^}]*\}\s*:\s*null,\s*bearerUserId,\s*userAgent: req\.headers\.get\("user-agent"\),\s*nowMs: Date\.now\(\),\s*\},\s*timingSafeEqualStr,\s*\);/;

/** A failed reply is logged when it is not ok, and only then. */
const FAILURE_LOG =
	/if \(!response\.ok\) \{\s*captureWebhookError\(\s*new Error\(`meta_capi_failed: HTTP \$\{response\.status\}`\),/;

/** The event buildRegistrationEvent is fed, field for field. */
const EVENT_MAPPING = [
	"userId: report.userId,",
	"email: decision.email,",
	"userAgent: decision.userAgent,",
	"clientIp: normalizeForwardedIp(getClientIp(req)),",
	"fbp: report.fbp,",
	"fbc: report.fbc,",
	"eventSourceUrl: report.eventSourceUrl,",
	"nowMs: Date.now(),",
].join(" ");

/** The fields buildRegistrationEvent is fed, whitespace collapsed, or null. */
function eventMapping(code: string): string | null {
	const match = code.match(
		/const event = await buildRegistrationEvent\(\{([^}]*)\}\);/,
	);
	return match?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

/** How many times `pattern` matches `code`. */
function count(code: string, pattern: RegExp): number {
	return [...code.matchAll(new RegExp(pattern.source, "g"))].length;
}

/** How many times `from`, a text or a pattern, occurs in `code`. */
function occurrences(code: string, from: string | RegExp): number {
	return typeof from === "string" ? code.split(from).length - 1 : count(code, from);
}

/** The stored report key hash, read through the leaf's check. */
const STORED_HASH_READ =
	/reportKeyHash: readReportKeyHash\(\s*user\.user_metadata\?\.meta_report_key_hash,\s*\),/;

/**
 * The joints between the blocks, each pinned as TOKEN runs into DECISION:
 * one block's last statement, only whitespace (CODE has no comment lines),
 * then the next block's first. With LOOKUP, TOKEN, DECISION and the account
 * limit, they leave no place from the report's read to the event where a
 * statement could sit, so none can rewrite the report, the account or the
 * decision there.
 */
const JOINTS: ReadonlyArray<readonly [string, RegExp]> = [
	[
		// The report check (its read and its 400) into createAdminClient into LOOKUP.
		"REPORT_CHECK_INTO_LOOKUP",
		/const report = readRegistrationReport\(body, env\.NEXT_PUBLIC_APP_URL\);\s*if \(!report\) \{\s*return new Response\(JSON\.stringify\(\{ error: "Invalid event" \}\), \{\s*status: 400,\s*headers: \{ \.\.\.getCorsHeaders\(req\), "Content-Type": "application\/json" \},\s*\}\);\s*\}\s*const supabase = createAdminClient\(\s*env\.SUPABASE_URL,\s*env\.SUPABASE_SERVICE_ROLE_KEY,\s*\);\s*const \{ data: found, error: lookupError \} =/,
	],
	[
		"LOOKUP_INTO_TOKEN",
		/const user = found\.user;\s*const header = req\.headers\.get\("Authorization"\) \?\? "";/,
	],
	[
		"DECISION_INTO_REFUSAL",
		/timingSafeEqualStr,\s*\);\s*if \(!decision\.send\) return noContent\(req\);/,
	],
	[
		"ACCOUNT_LIMIT_INTO_EVENT",
		/if \(accountLimited\) return noContent\(req\);\s*const event = await buildRegistrationEvent\(/,
	],
];

/**
 * A write to a dotted property of the report, the account, the decision or
 * the lookup's result: `=`, `??=`, `||=`, `&&=`, or `=` after one of the
 * one-character operators `-`, `+`, `*`, `/`, `%`, `&`, `|` and `^`. Not
 * allowed anywhere in the code, at a joint or not.
 */
const PROPERTY_WRITE =
	/\b(?:report|user|decision|found)(?:\??\.[\w$]+)+\s*(?:\?\?|\|\||&&|[-+*\/%&|^])?=(?!=)/;

/** An Object.assign or Object.defineProperty call, which can rewrite them with no dotted write. */
const OBJECT_WRITE = /\bObject\.(?:assign|defineProperty)\(/;

/** A console call, which would put what it prints (the report key, the email) in the edge logs. */
const CONSOLE = /\bconsole\./;

/**
 * The pins that `code` breaks: each block, mapping and joint must hold
 * exactly once, and each forbidden form must not appear.
 */
function brokenPins(code: string): string[] {
	const broken: string[] = [];
	for (const [name, pin] of [
		["LOOKUP", LOOKUP],
		["TOKEN", TOKEN],
		["DECISION", DECISION],
		["FAILURE_LOG", FAILURE_LOG],
		...JOINTS,
	] as const) {
		if (count(code, pin) !== 1) broken.push(name);
	}
	for (const [name, forbidden] of [
		["NO_PROPERTY_WRITE", PROPERTY_WRITE],
		["NO_OBJECT_WRITE", OBJECT_WRITE],
		["NO_CONSOLE", CONSOLE],
	] as const) {
		if (count(code, forbidden) !== 0) broken.push(name);
	}
	if (
		count(code, /const event = await buildRegistrationEvent\(/) !== 1 ||
		eventMapping(code) !== EVENT_MAPPING
	) {
		broken.push("EVENT_MAPPING");
	}
	if (accountMapping(code) !== ACCOUNT_MAPPING) broken.push("ACCOUNT_MAPPING");
	if (
		!code.includes(
			'import { timingSafeEqualStr } from "../_shared/timing-safe.ts";',
		) ||
		count(code, /\btimingSafeEqualStr\b/) !== 2
	) {
		broken.push("COMPARE");
	}
	return broken;
}

describe("meta-capi runs its checks in order", () => {
	it("answers preflight, refuses other methods, limits, validates env, honours GPC, reads and checks the body, looks the account up, decides, limits per account, then sends", () => {
		expect(orderViolation(CODE)).toBeNull();
	});

	it("catches a planted body read above the limiter", () => {
		const planted = CODE.replace(
			"const rateLimited = await rateLimit(",
			"const early = await req.text();\n\tconst rateLimited = await rateLimit(",
		);
		expect(planted).not.toBe(CODE);
		expect(orderViolation(planted)).toBe("more than one body read");
	});

	it("catches the GPC check moved below the account lookup", () => {
		const gpcLine =
			'if (isGpcSignal(req.headers.get("sec-gpc"))) return noContent(req);';
		expect(CODE).toContain(gpcLine);
		const planted = CODE.replace(gpcLine, "").replace(
			"const user = found.user;",
			`const user = found.user;\n\t\t${gpcLine}`,
		);
		expect(orderViolation(planted)).toBe("body read before GPC check");
	});

	it.each([
		[
			"the preflight deleted",
			/const optionsResponse = handleCorsOptions\(req\);\s*if \(optionsResponse\) return optionsResponse;/,
		],
		["its answer deleted", /if \(optionsResponse\) return optionsResponse;/],
	])("catches %s", (_name, deleted) => {
		const planted = CODE.replace(deleted, "");
		expect(planted).not.toBe(CODE);
		expect(orderViolation(planted)).toBe("no CORS preflight");
	});

	it("catches the account limit deleted, or answering with anything but 204", () => {
		const limit = CODE.match(ACCOUNT_LIMIT_CALL)?.[0] ?? "";
		expect(limit).not.toBe("");
		expect(orderViolation(CODE.replace(limit, ""))).toBe("no account limit");
		expect(
			orderViolation(
				CODE.replace(
					limit,
					limit.replace(
						"if (accountLimited) return noContent(req);",
						"if (accountLimited) return accountLimited;",
					),
				),
			),
		).toBe("no account limit");
	});

	it("catches the account limit moved above the decision's refusal", () => {
		// Every refused report would then use up the account's one send.
		const refusal = "if (!decision.send) return noContent(req);";
		const limit = CODE.match(ACCOUNT_LIMIT_CALL)?.[0] ?? "";
		expect(limit).not.toBe("");
		const planted = CODE.replace(limit, "").replace(
			refusal,
			`${limit}\n\t\t${refusal}`,
		);
		expect(planted).not.toBe(CODE);
		expect(orderViolation(planted)).toBe("no account limit");
	});
});

describe("meta-capi keeps to the edge function rules", () => {
	it("validates its whole environment in one call", () => {
		const calls = callArgs(CODE, "validateEnv(");
		expect(calls).toHaveLength(1);
		const call = calls[0] ?? "";
		for (const name of [
			"SUPABASE_URL",
			"SUPABASE_SERVICE_ROLE_KEY",
			"META_PIXEL_ID",
			"META_CAPI_ACCESS_TOKEN",
			"NEXT_PUBLIC_APP_URL",
			"SENTRY_DSN",
			"CLIENT_IP_FORWARD_SECRET",
			"META_TEST_EVENT_CODE",
		]) {
			expect(call).toContain(`"${name}"`);
		}
		expect(call).toMatch(
			/required: \[[^\]]*"META_CAPI_ACCESS_TOKEN"[^\]]*\]/,
		);
		expect(call).toMatch(/optional: \[[^\]]*"META_TEST_EVENT_CODE"[^\]]*\]/);
	});

	it("answers every decided outcome with 204, the account limit included", () => {
		expect(CODE).toContain("if (!decision.send) return noContent(req);");
		expect(CODE).toContain("if (accountLimited) return noContent(req);");
		expect(CODE).toMatch(/new Response\(null, \{ status: 204, headers: getCorsHeaders\(req\) \}\)/);
	});

	it("never takes an event id or an email address from the body", () => {
		// The event's email is pinned in EVENT_MAPPING: the decision's.
		expect(CODE).not.toMatch(/event_id/);
		expect(CODE).not.toMatch(/body\.(?:email|user_id|event_id)/);
	});

	it("looks the account up, and throws only for an auth service error, never for a missing account", () => {
		expect(count(CODE, LOOKUP)).toBe(1);
	});

	it("feeds the identity rule a verified token, never the body's say-so", () => {
		expect(count(CODE, TOKEN)).toBe(1);
	});

	it("feeds decideRegistration the body's account id and report key, the verified token, the request's user agent, the current time and the constant-time compare", () => {
		expect(count(CODE, DECISION)).toBe(1);
		// The compare is the shared constant-time one, imported, and used once.
		expect(CODE).toContain(
			'import { timingSafeEqualStr } from "../_shared/timing-safe.ts";',
		);
		expect(count(CODE, /\btimingSafeEqualStr\b/)).toBe(2);
	});

	it("feeds the identity rule the admin lookup's account, field for field", () => {
		expect(accountMapping(CODE)).toBe(ACCOUNT_MAPPING);
	});

	it("logs a failed reply only when Meta's answer is not ok", () => {
		expect(count(CODE, FAILURE_LOG)).toBe(1);
	});

	it("builds the event from the decision, the report and the request's normalized address, field for field", () => {
		expect(count(CODE, /const event = await buildRegistrationEvent\(/)).toBe(1);
		expect(eventMapping(CODE)).toBe(EVENT_MAPPING);
	});

	it("holds every pinned block exactly once", () => {
		expect(brokenPins(CODE)).toEqual([]);
	});

	it("runs each block straight into the next, from the report check to the event", () => {
		for (const [name, joint] of JOINTS) {
			expect(count(CODE, joint), name).toBe(1);
		}
	});

	it("writes no property of the report, the account, the decision or the lookup's result, and makes no console call", () => {
		expect(count(CODE, PROPERTY_WRITE)).toBe(0);
		expect(count(CODE, OBJECT_WRITE)).toBe(0);
		expect(count(CODE, CONSOLE)).toBe(0);
	});

	it.each([
		["the account id from the body", "id: user.id,", "id: report.userId,"],
		["no email", "email: user.email ?? null,", "email: null,"],
		[
			"a creation time of now",
			"createdAt: user.created_at ?? null,",
			"createdAt: new Date().toISOString(),",
		],
		[
			"no confirmation time",
			"emailConfirmedAt: user.email_confirmed_at ?? null,",
			"emailConfirmedAt: null,",
		],
		[
			"measurement taken as allowed",
			"adMeasurement: user.user_metadata?.ad_measurement === true,",
			"adMeasurement: true,",
		],
		[
			"measurement read loosely",
			"adMeasurement: user.user_metadata?.ad_measurement === true,",
			"adMeasurement: Boolean(user.user_metadata?.ad_measurement),",
		],
		["no stored report key hash", STORED_HASH_READ, "reportKeyHash: null,"],
		[
			"the stored report key hash taken unchecked",
			STORED_HASH_READ,
			"reportKeyHash: user.user_metadata?.meta_report_key_hash ?? null,",
		],
	])("catches a planted mapping of %s", (_name, from, to) => {
		expect(occurrences(CODE, from)).toBe(1);
		expect(accountMapping(CODE.replace(from, to))).not.toBe(ACCOUNT_MAPPING);
	});

	const T2 = "\t\t";
	const T3 = "\t\t\t";
	const T4 = "\t\t\t\t";
	it.each([
		// [what, from, to, the pin that catches it]
		[
			"lookup that throws for a missing account too (M1)",
			"if (lookupError && lookupError.status !== 404) {",
			"if (lookupError) {",
			"LOOKUP",
		],
		[
			"lookup that throws only for a 5xx (X5)",
			"if (lookupError && lookupError.status !== 404) {",
			"if (lookupError && (lookupError.status ?? 500) >= 500) {",
			"LOOKUP",
		],
		[
			"token user taken from the body when there is no token (M2)",
			`${T4}bearerUserId,\n`,
			`${T4}bearerUserId: bearerUserId ?? report.userId,\n`,
			"DECISION",
		],
		[
			"token user taken from the body (A1)",
			`${T4}bearerUserId,\n`,
			`${T4}bearerUserId: report.userId,\n`,
			"DECISION",
		],
		[
			"token user initialized from the body (X1)",
			"let bearerUserId: string | null = null;",
			"let bearerUserId: string | null = report.userId;",
			"TOKEN",
		],
		[
			"token check inverted (X2)",
			"if (token) {",
			"if (!token) {",
			"TOKEN",
		],
		[
			"token user filled in after the token block (A1c)",
			`bearerUserId = data.user?.id ?? null;\n${T2}}\n`,
			`bearerUserId = data.user?.id ?? null;\n${T2}}\n${T2}bearerUserId ??= user?.id ?? null;\n`,
			"TOKEN",
		],
		[
			"decision clock taken from the account (M5)",
			`${T4}nowMs: Date.now(),\n${T3}},`,
			`${T4}nowMs: user ? Date.parse(user.created_at) : Date.now(),\n${T3}},`,
			"DECISION",
		],
		[
			"decision clock set to the creation time",
			`${T4}nowMs: Date.now(),\n${T3}},`,
			`${T4}nowMs: Date.parse(user?.created_at ?? ""),\n${T3}},`,
			"DECISION",
		],
		[
			"user agent made up when there is none (X3)",
			'userAgent: req.headers.get("user-agent"),',
			'userAgent: req.headers.get("user-agent") ?? "unknown",',
			"DECISION",
		],
		[
			"fixed user agent (A2)",
			'userAgent: req.headers.get("user-agent"),',
			'userAgent: "Mozilla/5.0",',
			"DECISION",
		],
		[
			"report key left out",
			"reportKey: report.reportKey,",
			"reportKey: null,",
			"DECISION",
		],
		[
			"compare that is not constant-time",
			`timingSafeEqualStr,\n${T2});`,
			`(a: string, b: string) => a === b,\n${T2});`,
			"DECISION",
		],
		[
			"compare that always matches",
			`timingSafeEqualStr,\n${T2});`,
			`() => true,\n${T2});`,
			"DECISION",
		],
		[
			"compare of its own in place of the shared one",
			'import { timingSafeEqualStr } from "../_shared/timing-safe.ts";',
			"const timingSafeEqualStr = (a: string, b: string) => a === b;",
			"COMPARE",
		],
		[
			"address sent without normalizing (M4)",
			"clientIp: normalizeForwardedIp(getClientIp(req)),",
			"clientIp: getClientIp(req),",
			"EVENT_MAPPING",
		],
		[
			"address never sent (A3)",
			"clientIp: normalizeForwardedIp(getClientIp(req)),",
			"clientIp: null,",
			"EVENT_MAPPING",
		],
		[
			"page taken from the Referer, query and all (X4)",
			"eventSourceUrl: report.eventSourceUrl,",
			'eventSourceUrl: req.headers.get("referer") ?? report.eventSourceUrl,',
			"EVENT_MAPPING",
		],
		["fbc cookie dropped (X7)", "fbc: report.fbc,", "fbc: null,", "EVENT_MAPPING"],
		[
			"event time of zero",
			`${T3}nowMs: Date.now(),\n${T2}});`,
			`${T3}nowMs: 0,\n${T2}});`,
			"EVENT_MAPPING",
		],
		[
			"failure log on a reply that is ok (M12)",
			"if (!response.ok) {",
			"if (response.ok) {",
			"FAILURE_LOG",
		],
		[
			// A pin that only had to match once at least would pass this.
			"failure log written twice",
			"if (!response.ok) {",
			`if (!response.ok) {\n${T4}captureWebhookError(\n${T4}\tnew Error(\`meta_capi_failed: HTTP \${response.status}\`),\n${T4}\t{ event: "meta_capi_failed" },\n${T4});\n${T3}}\n${T3}if (!response.ok) {`,
			"FAILURE_LOG",
		],
	])("catches a planted %s", (_what, from, to, pin) => {
		expect(occurrences(CODE, from)).toBe(1);
		expect(brokenPins(CODE.replace(from, to))).toContain(pin);
	});

	it.each([
		// [what, from, to, the pins that catch it: its joint, and its forbidden form]
		[
			"account marked as allowing measurement between the lookup and the token block (G1)",
			"const user = found.user;",
			`const user = found.user;\n${T2}if (user) user.user_metadata = { ...user.user_metadata, ad_measurement: true };`,
			["LOOKUP_INTO_TOKEN", "NO_PROPERTY_WRITE"],
		],
		[
			"account made unconfirmed between the lookup and the token block (G1b)",
			"const user = found.user;",
			`const user = found.user;\n${T2}if (user) user.email_confirmed_at = undefined;`,
			["LOOKUP_INTO_TOKEN", "NO_PROPERTY_WRITE"],
		],
		[
			"decision overridden between the call and its refusal (G2)",
			"if (!decision.send) return noContent(req);",
			`Object.assign(decision, {\n${T3}send: true,\n${T3}email: user?.email ?? "",\n${T3}userAgent: req.headers.get("user-agent") ?? "",\n${T2}});\n${T2}if (!decision.send) return noContent(req);`,
			["DECISION_INTO_REFUSAL", "NO_OBJECT_WRITE"],
		],
		[
			"page taken from the Referer between the account limit and the event (G3)",
			"if (accountLimited) return noContent(req);",
			`if (accountLimited) return noContent(req);\n${T2}report.eventSourceUrl = req.headers.get("referer") ?? report.eventSourceUrl;`,
			["ACCOUNT_LIMIT_INTO_EVENT", "NO_PROPERTY_WRITE"],
		],
		[
			"report key dropped between the report check and the lookup (G4)",
			"const supabase = createAdminClient(",
			`report.reportKey = null;\n${T2}const supabase = createAdminClient(`,
			["REPORT_CHECK_INTO_LOOKUP", "NO_PROPERTY_WRITE"],
		],
		[
			"report and decision logged between the call and its refusal (G5)",
			"if (!decision.send) return noContent(req);",
			`console.log("meta_capi_decision", JSON.stringify({ report, decision }));\n${T2}if (!decision.send) return noContent(req);`,
			["DECISION_INTO_REFUSAL", "NO_CONSOLE"],
		],
	])("catches a planted %s", (_what, from, to, pins) => {
		expect(occurrences(CODE, from)).toBe(1);
		expect(brokenPins(CODE.replace(from, to))).toEqual(
			expect.arrayContaining(pins),
		);
	});

	it("sends the access token as a form field and never in a URL", () => {
		expect(CODE).toContain("accessToken: env.META_CAPI_ACCESS_TOKEN");
		expect(CODE).toContain("body: new URLSearchParams(request.fields)");
		// No template literal (a URL is built from one) holds the token.
		const templates = CODE.match(/`[^`]*`/g) ?? [];
		expect(templates.length).toBeGreaterThan(0);
		for (const template of templates) {
			expect(template).not.toMatch(/ACCESS_TOKEN|accessToken/);
		}
		expect(CODE).not.toContain("access_token");
		expect(CODE).toContain("signal: AbortSignal.timeout(META_TIMEOUT_MS)");
	});

	it("sends inside a try of its own, so a failed send is logged and still answers 204", () => {
		const send = innermostTry(CODE, "await fetch(request.url, {");
		expect(send).not.toBeNull();
		expect(send?.body).toContain("metaEventsRequest(event, {");
		expect(send?.body).toContain("response.json()");
		// The catch logs the error it caught and falls through: no return, no
		// rethrow, and the next statement is the 204.
		expect(send?.handler.replace(/\s+/g, " ").trim()).toBe(
			`captureWebhookError( ${send?.name}, { event: "meta_capi_failed", status: 0 }, { event: "meta_capi_failed" }, );`,
		);
		expect(send?.after.trimStart().startsWith("return noContent(req);")).toBe(
			true,
		);
	});

	it("logs a failed send with Meta's status, code and trace id, or the error thrown, and nothing else", () => {
		const calls = callArgs(CODE, "captureWebhookError(");
		expect(calls).toHaveLength(2);
		expect(calls[0]).toContain("metaReplySummary(response.status, reply)");
		expect(calls[1]).toMatch(/^\(\s*err,\s*\{ event: "meta_capi_failed", status: 0 \},/);
		for (const call of calls) {
			// `event:` is the log's own key; any other `event` is the event itself.
			expect(call).not.toMatch(/\bevent\b(?!:)/);
			for (const leak of [
				"email",
				"clientIp",
				"report",
				"user_data",
				"headers",
				"request",
				"fields",
				"accessToken",
				"ACCESS_TOKEN",
				"decision",
			]) {
				expect(call).not.toContain(leak);
			}
		}
	});

	it("puts no error message in a response body", () => {
		expect(CODE).not.toMatch(/\.message/);
		expect(CODE).toContain('errorResponse(req, 500, err, { action: "meta_capi" })');
	});

	it("names the identity-from-the-body exception in its header", () => {
		expect(HEADER).toContain(
			"THE ONE EXCEPTION TO CLAUDE.md's \"never identity from the body\"",
		);
		expect(HEADER).toContain(
			"without a Bearer token, the account must be unconfirmed and created at most ten minutes ago",
		);
		expect(HEADER).toContain(
			"a confirmed account needs a Bearer token, and a token must belong to the same account",
		);
	});

	it("names in its header the report key a report without a token needs, and why the account keeps only its hash", () => {
		expect(HEADER).toContain(
			"without a Bearer token, the report must also carry the report key whose SHA-256 the sign-up saved with the account (meta_report_key_hash), so only the browser that created the account can report it",
		);
		expect(HEADER).toContain(
			"v2.200.0's signup handler (internal/api/signup.go) does not update an existing unconfirmed user (\"do not update the user because we can't be sure of their claimed identity\") and answers with that user, its id and user metadata included",
		);
	});

	it("names in its header the creating browser's choice, the two-copy bound and the uniform 204", () => {
		expect(HEADER).toContain(
			"nothing is sent for an account whose flag is not true, whoever reports it",
		);
		expect(HEADER).toContain(
			"so at most two server copies of one account's sign-up reach Meta",
		);
		expect(HEADER).toContain(
			"-> 204 under GPC, and for every well-formed report past the per-IP limit and the account lookup: sent, refused (the identity rule, the account's choice, the account limit) or failed at Meta (logged)",
		);
		expect(HEADER).toContain(
			"-> 429 { error: 'Too many requests' }: the per-IP limit, on a breach and on a limiter error alike",
		);
		expect(HEADER).toContain("any method but POST -> 405");
	});
});

describe("meta-capi is registered for a manual deploy", () => {
	it("config.toml has verify_jwt = false, the shared import map and the exception named", () => {
		const block = tomlBlock(CONFIG, "[functions.meta-capi]");
		expect(block).toMatch(/^verify_jwt = false$/m);
		expect(block).toContain('import_map = "./functions/deno.json"');
		const comment = tomlComment(CONFIG, "[functions.meta-capi]");
		expect(comment).toContain(
			"an exception to CLAUDE.md's \"never identity from the body\"",
		);
		expect(comment).toContain(
			"Without a Bearer token it acts only for an unconfirmed account created at most ten minutes ago",
		);
		expect(comment).toContain(
			"and only on a report carrying the key whose hash the sign-up saved with the account (meta_report_key_hash, a key only the creating browser holds)",
		);
		expect(comment).toContain(
			"a confirmed account needs a Bearer token for that same user",
		);
		expect(comment).toContain(
			"it sends only for an account whose sign-up browser allowed ad measurement then",
		);
		expect(comment).toContain(
			"to one send per account per clock hour (at most two per account)",
		);
	});

	it("the deploy script lists it with verify_jwt false", () => {
		expect(DEPLOY).toContain(
			'{ slug: "meta-capi", entrypoint: "index.ts", verify_jwt: false },',
		);
	});
});
