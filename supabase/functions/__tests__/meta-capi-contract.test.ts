/**
 * `meta-capi` source contract (pre-campaign fix list P0-1).
 *
 * WHAT THIS FILE PROVES. Properties a read of the source text can establish:
 * the CORS preflight is answered first and any method but POST refused; the
 * per-IP limiter runs before the body is read and before any account lookup;
 * Global Privacy Control stops the request before the body is read; there is
 * one validateEnv call, with the function's full list; the event id is never
 * read from the body; the identity rule is decideRegistration's, fed the
 * admin lookup's account field for field (the creating browser's
 * ad_measurement flag included) and a verified token; one send per account
 * per hour is allowed directly after the decision's refusal, so a refused
 * report never uses it up, and a refusal there answers 204;
 * the access token reaches Meta only as a form field; the send has its own
 * try, so a failure is logged and still answers 204; both failure logs carry
 * Meta's status, code and trace id or the error thrown, never the event, the
 * IP address or the email; and the config.toml block and the deploy entry
 * exist, naming the exception to "never identity from the body".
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
	["decision", /decideRegistration\(\{/],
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
].join(" ");

/** The fields of the `account` decideRegistration is fed, whitespace collapsed, or null. */
function accountMapping(code: string): string | null {
	const match = code.match(/account: user\s*\?\s*\{([^}]*)\}\s*:\s*null,/);
	return match?.[1]?.replace(/\s+/g, " ").trim() ?? null;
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
		expect(CODE).not.toMatch(/event_id/);
		expect(CODE).not.toMatch(/body\.(?:email|user_id|event_id)/);
		expect(CODE).toContain("email: decision.email");
	});

	it("feeds the identity rule a verified token, never the body's say-so", () => {
		expect(CODE).toContain('header.startsWith("Bearer ")');
		expect(CODE).toMatch(/bearerUserId = data\.user\?\.id \?\? null;/);
	});

	it("feeds the identity rule the admin lookup's account, field for field", () => {
		expect(accountMapping(CODE)).toBe(ACCOUNT_MAPPING);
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
	])("catches a planted mapping of %s", (_name, from, to) => {
		expect(CODE).toContain(from);
		expect(accountMapping(CODE.replace(from, to))).not.toBe(ACCOUNT_MAPPING);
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

	it("names in its header the creating browser's choice, the two-copy bound and the uniform 204", () => {
		expect(HEADER).toContain(
			"nothing is sent for an account whose flag is not true, whoever reports it",
		);
		expect(HEADER).toContain(
			"so at most two server copies of one account's sign-up reach Meta",
		);
		expect(HEADER).toContain(
			"-> 204 under GPC and for every well-formed report: sent, refused (the identity rule, the account's choice, the account limit) or failed at Meta (logged)",
		);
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
