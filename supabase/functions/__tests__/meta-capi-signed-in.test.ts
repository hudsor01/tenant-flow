/**
 * `meta-capi`'s second mode (pre-campaign fix list P0-4 follow-up): the
 * sign-up of an account created with Google sign-in, reported by that
 * account's own signed-in browser.
 *
 * RUN FOR REAL, from `_shared/meta-capi-event.ts`: which bodies are a
 * signed-in report (`readSignedInReport`), when one is sent
 * (`decideSignedInRegistration`: not for an account past its first hour, not
 * for one the sign-up dialog made a report key for, not when the browser or
 * the account's creating browser says no, not for a token that verifies no
 * one), the page it is sent for (`signInPageAddress`), and the event it
 * becomes (the sign-up dialog's event id, so Meta would pair the two). The
 * parity block runs the browser's half too
 * (`reportSignedInRegistration` in `#lib/analytics/meta-pixel`): what it
 * posts must be a signed-in report and not the dialog's.
 *
 * READ AS TEXT, because `signed-in.ts` and `index.ts` import `../_shared/*.ts`
 * with Deno extensions and Vitest cannot import them: the handler takes its
 * account from the verified Bearer token and nothing else, feeds the decision
 * field for field, limits per account under the other mode's key only after
 * the decision, builds the event from the decision and the sign-in page,
 * answers 204 on every path and logs as `index.ts` does; and `index.ts`
 * hands a signed-in report over after its shared checks and before it reads
 * the dialog's report. `meta-capi-contract.test.ts` holds everything else
 * about `index.ts`, unchanged. The deployed function is not run here.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportSignedInRegistration } from "#lib/analytics/meta-pixel";
import {
	buildRegistrationEvent,
	decideSignedInRegistration,
	isFirstHourAccount,
	readRegistrationReport,
	readSignedInReport,
	signInPageAddress,
} from "../_shared/meta-capi-event";

const sha256 = (text: string) =>
	createHash("sha256").update(text).digest("hex");

const USER = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const APP = "https://tenantflow.app";
const NOW = Date.parse("2026-12-21T18:00:00.000Z");
const MINUTE = 60_000;
const UA =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const FBP = "fb.1.1766253600000.1116446470";
const FBC = "fb.1.1766253600000.IwAR2F4-dbP0l7Mn1IawQQGCINEz7PYXQvwjNwB";

/** An ISO timestamp `ms` before NOW. */
const ago = (ms: number) => new Date(NOW - ms).toISOString();

type Facts = Parameters<typeof decideSignedInRegistration>[0];
type Account = NonNullable<Facts["account"]>;

/** A Google account five minutes old: no sign-up metadata of ours at all. */
const googleAccount = (over: Partial<Account> = {}): Account => ({
	id: USER,
	email: "owner@example.com",
	createdAt: ago(5 * MINUTE),
	reportKeyHash: undefined,
	signUpAdMeasurement: undefined,
	...over,
});

const facts = (over: Partial<Facts> = {}): Facts => ({
	adMeasurement: true,
	account: googleAccount(),
	userAgent: UA,
	nowMs: NOW,
	...over,
});

describe("readSignedInReport: a body that states ad_measurement and names no account", () => {
	it("reads the browser's statement and Meta's two cookies", () => {
		expect(
			readSignedInReport({ ad_measurement: true, fbp: FBP, fbc: FBC }),
		).toEqual({ adMeasurement: true, fbp: FBP, fbc: FBC });
		expect(readSignedInReport({ ad_measurement: false })).toEqual({
			adMeasurement: false,
			fbp: null,
			fbc: null,
		});
	});

	it("drops a malformed cookie, and ignores a page address, an email and an event id", () => {
		expect(
			readSignedInReport({
				ad_measurement: true,
				fbp: "not-a-cookie",
				fbc: 7,
				event_source_url: `${APP}/dashboard?tab=1`,
				email: "someone@example.com",
				event_id: "x",
			}),
		).toEqual({ adMeasurement: true, fbp: null, fbc: null });
	});

	it.each([
		["a body that names an account", { ad_measurement: true, user_id: USER }],
		["a null account id", { ad_measurement: true, user_id: null }],
		["a statement that is not a Boolean", { ad_measurement: "true" }],
		["a statement of 1", { ad_measurement: 1 }],
		["no statement", { fbp: FBP }],
		["an array", [{ ad_measurement: true }]],
		["null", null],
		["a string", "ad_measurement"],
	])("is not one: %s", (_name, body) => {
		expect(readSignedInReport(body)).toBeNull();
	});

	it("leaves the sign-up dialog's report to the other mode, and is never read as one", () => {
		const dialog = {
			user_id: USER,
			report_key: "a1".repeat(32),
			event_source_url: `${APP}/pricing`,
			fbp: FBP,
			fbc: null,
		};
		expect(readSignedInReport(dialog)).toBeNull();
		expect(readRegistrationReport(dialog, APP)).not.toBeNull();
		// And the other way: a signed-in report is no dialog report (it would
		// answer 400 there, as it did before this mode existed).
		expect(readRegistrationReport({ ad_measurement: true }, APP)).toBeNull();
	});
});

describe("decideSignedInRegistration: the token's account, in its first hour, never the dialog's, only with a yes", () => {
	it("sends for a fresh Google account whose browser allows ad measurement", () => {
		expect(decideSignedInRegistration(facts())).toEqual({
			send: true,
			userId: USER,
			email: "owner@example.com",
			userAgent: UA,
		});
	});

	it("refuses a bad token: no verified account, nothing sent", () => {
		expect(decideSignedInRegistration(facts({ account: null }))).toEqual({
			send: false,
			reason: "no_session",
		});
	});

	it("refuses an account past its first hour, and sends at 59 minutes", () => {
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ createdAt: ago(61 * MINUTE) }) }),
			),
		).toEqual({ send: false, reason: "too_old" });
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ createdAt: ago(59 * MINUTE) }) }),
			).send,
		).toBe(true);
		for (const createdAt of [null, "not a date"]) {
			expect(
				decideSignedInRegistration(
					facts({ account: googleAccount({ createdAt }) }),
				),
			).toEqual({ send: false, reason: "too_old" });
		}
	});

	it.each([
		["a report key hash", "a1".repeat(32)],
		["something that is not a hash", "tampered"],
		["an empty string", ""],
		["a number", 0],
	])("refuses an account whose metadata holds meta_report_key_hash: %s", (_name, reportKeyHash) => {
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ reportKeyHash }) }),
			),
		).toEqual({ send: false, reason: "reported_at_sign_up" });
	});

	it("reads a null meta_report_key_hash as none", () => {
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ reportKeyHash: null }) }),
			).send,
		).toBe(true);
	});

	it("refuses when the browser states ad_measurement false", () => {
		expect(decideSignedInRegistration(facts({ adMeasurement: false }))).toEqual(
			{ send: false, reason: "measurement_off" },
		);
	});

	it("refuses an account whose creating browser said no, whatever this browser states", () => {
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ signUpAdMeasurement: false }) }),
			),
		).toEqual({ send: false, reason: "measurement_off" });
		// A saved yes, without a report key, is no refusal.
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ signUpAdMeasurement: true }) }),
			).send,
		).toBe(true);
	});

	it("refuses without an email, which Meta matches on, or a user agent, which it requires", () => {
		expect(
			decideSignedInRegistration(
				facts({ account: googleAccount({ email: null }) }),
			),
		).toEqual({ send: false, reason: "no_email" });
		expect(decideSignedInRegistration(facts({ userAgent: null }))).toEqual({
			send: false,
			reason: "no_user_agent",
		});
	});
});

describe("isFirstHourAccount: an hour either side of now", () => {
	it("holds at the hour and not a second past it", () => {
		expect(isFirstHourAccount(ago(60 * MINUTE), NOW)).toBe(true);
		expect(isFirstHourAccount(ago(60 * MINUTE + 1000), NOW)).toBe(false);
		expect(isFirstHourAccount(ago(-60 * MINUTE), NOW)).toBe(true);
		expect(isFirstHourAccount(ago(-61 * MINUTE), NOW)).toBe(false);
		expect(isFirstHourAccount(undefined, NOW)).toBe(false);
		expect(isFirstHourAccount("", NOW)).toBe(false);
	});
});

describe("the event a signed-in report becomes", () => {
	it("is sent for the sign-in page on the app's origin, whatever the app URL's path", () => {
		expect(signInPageAddress(APP)).toBe("https://tenantflow.app/login");
		expect(signInPageAddress("https://tenantflow.app/dashboard?x=1#y")).toBe(
			"https://tenantflow.app/login",
		);
		expect(() => signInPageAddress("not a url")).toThrow();
	});

	it("carries the event id the sign-up dialog's copy would: the SHA-256 of registration:<user id>", async () => {
		const decision = decideSignedInRegistration(facts());
		if (!decision.send) throw new Error("expected a send");
		const event = await buildRegistrationEvent({
			userId: decision.userId,
			email: decision.email,
			userAgent: decision.userAgent,
			clientIp: "203.0.113.7",
			fbp: FBP,
			fbc: null,
			eventSourceUrl: signInPageAddress(APP),
			nowMs: NOW,
		});
		expect(event.event_name).toBe("CompleteRegistration");
		expect(event.event_id).toBe(sha256(`registration:${USER}`));
		expect(event.event_source_url).toBe("https://tenantflow.app/login");
		expect(event.user_data).toEqual({
			em: [sha256("owner@example.com")],
			external_id: [sha256(USER)],
			client_user_agent: UA,
			client_ip_address: "203.0.113.7",
			fbp: FBP,
		});
	});
});

describe("parity: what the browser posts is a signed-in report", () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		window.localStorage.clear();
		vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project-ref.supabase.co");
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
		fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal("fetch", fetchMock);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("reads as one, names no account and no page, and carries the session token", async () => {
		const accessToken = vi.fn().mockResolvedValue("session-token");
		await reportSignedInRegistration({
			userId: USER,
			createdAt: new Date(Date.now() - 5 * MINUTE).toISOString(),
			reportedAtSignUp: false,
			accessToken,
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://project-ref.supabase.co/functions/v1/meta-capi");
		expect(init.headers).toMatchObject({
			Authorization: "Bearer session-token",
		});
		const body: unknown = JSON.parse(String(init.body));
		expect(body).toEqual({ ad_measurement: true, fbp: null, fbc: null });
		expect(readSignedInReport(body)).toEqual({
			adMeasurement: true,
			fbp: null,
			fbc: null,
		});
		expect(String(init.body)).not.toContain(USER);
	});

	it("applies the function's own hour: nothing is asked, and no token read, for an older account", async () => {
		const accessToken = vi.fn().mockResolvedValue("session-token");
		await reportSignedInRegistration({
			userId: USER,
			createdAt: new Date(Date.now() - 61 * MINUTE).toISOString(),
			reportedAtSignUp: false,
			accessToken,
		});
		expect(fetchMock).not.toHaveBeenCalled();
		expect(accessToken).not.toHaveBeenCalled();
	});
});

/** Comments name what the code must not do; assertions run on code only. */
function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/^[ \t]*\/\/.*$/gm, "");
}

const HANDLER = stripComments(
	readFileSync(
		resolve(process.cwd(), "supabase/functions/meta-capi/signed-in.ts"),
		"utf8",
	),
);
const INDEX = stripComments(
	readFileSync(
		resolve(process.cwd(), "supabase/functions/meta-capi/index.ts"),
		"utf8",
	),
);

/** How many times `pattern` matches `code`. */
function count(code: string, pattern: RegExp): number {
	return [...code.matchAll(new RegExp(pattern.source, "g"))].length;
}

/** The account comes from the verified token, straight into the decision. */
const IDENTITY =
	/const supabase = createAdminClient\(config\.supabaseUrl, config\.serviceRoleKey\);\s*const auth = await validateBearerAuth\(req, supabase\);\s*const account = "error" in auth \? null : auth\.user;\s*const decision = decideSignedInRegistration\(\{/;

/** The whole decision call, field for field. */
const DECISION =
	/const decision = decideSignedInRegistration\(\{\s*adMeasurement: report\.adMeasurement,\s*account: account\s*\?\s*\{\s*id: account\.id,\s*email: account\.email \?\? null,\s*createdAt: account\.created_at \?\? null,\s*reportKeyHash: account\.user_metadata\?\.meta_report_key_hash,\s*signUpAdMeasurement: account\.user_metadata\?\.ad_measurement,\s*\}\s*:\s*null,\s*userAgent: req\.headers\.get\("user-agent"\),\s*nowMs: Date\.now\(\),\s*\}\);\s*if \(!decision\.send\) return noContent\(req\);/;

/** The other mode's limit and key, directly after the refusal, into the event. */
const ACCOUNT_LIMIT =
	/if \(!decision\.send\) return noContent\(req\);\s*const accountLimited = await rateLimit\(req, \{\s*identifier: decision\.userId,\s*prefix: "meta-capi-account",\s*maxRequests: 1,\s*windowMs: 3_600_000,\s*\}\);\s*if \(accountLimited\) return noContent\(req\);\s*const event = await buildRegistrationEvent\(\{/;

/** The event, field for field. */
const EVENT_MAPPING = [
	"userId: decision.userId,",
	"email: decision.email,",
	"userAgent: decision.userAgent,",
	"clientIp: normalizeForwardedIp(getClientIp(req)),",
	"fbp: report.fbp,",
	"fbc: report.fbc,",
	"eventSourceUrl: signInPageAddress(config.appUrl),",
	"nowMs: Date.now(),",
].join(" ");

function eventMapping(code: string): string | null {
	const match = code.match(
		/const event = await buildRegistrationEvent\(\{([^}]*)\}\);/,
	);
	return match?.[1]?.replace(/\s+/g, " ").trim() ?? null;
}

/** The hand-off in index.ts: after the body is parsed, before the dialog's report is read. */
const HAND_OFF =
	/const signedIn = readSignedInReport\(body\);\s*if \(signedIn\) \{\s*return await reportSignedInRegistration\(req, signedIn, \{\s*supabaseUrl: env\.SUPABASE_URL,\s*serviceRoleKey: env\.SUPABASE_SERVICE_ROLE_KEY,\s*appUrl: env\.NEXT_PUBLIC_APP_URL,\s*pixelId: env\.META_PIXEL_ID,\s*accessToken: env\.META_CAPI_ACCESS_TOKEN,\s*testEventCode: env\.META_TEST_EVENT_CODE \?\? null,\s*\}\);\s*\}\s*const report = readRegistrationReport\(body, env\.NEXT_PUBLIC_APP_URL\);/;

/** The pins `handler` breaks. */
function brokenPins(handler: string): string[] {
	const broken: string[] = [];
	for (const [name, pin] of [
		["IDENTITY", IDENTITY],
		["DECISION", DECISION],
		["ACCOUNT_LIMIT", ACCOUNT_LIMIT],
	] as const) {
		if (count(handler, pin) !== 1) broken.push(name);
	}
	if (
		count(handler, /const event = await buildRegistrationEvent\(/) !== 1 ||
		eventMapping(handler) !== EVENT_MAPPING
	) {
		broken.push("EVENT_MAPPING");
	}
	// Nothing of the request but its token, its user agent and its address:
	// no body, no other header, and nothing written to what was decided.
	if (
		/\breq\.(?:json|text|formData|body|url)\b/.test(handler) ||
		count(handler, /req\.headers\.get\(/) !== 1 ||
		/\b(?:report|account|decision|auth)(?:\??\.[\w$]+)+\s*(?:\?\?|\|\||&&|[-+*/%&|^])?=(?!=)/.test(
			handler,
		) ||
		/\bObject\.(?:assign|defineProperty)\(/.test(handler) ||
		/\buser_id\b|\bevent_source_url\b|\breferer\b/i.test(handler)
	) {
		broken.push("NOTHING_ELSE_OF_THE_REQUEST");
	}
	return broken;
}

describe("signed-in.ts takes its account from the token and sends as the other mode does", () => {
	it("holds every pin", () => {
		expect(brokenPins(HANDLER)).toEqual([]);
	});

	it.each([
		[
			"token's failure read as a user",
			'const account = "error" in auth ? null : auth.user;',
			"const account = auth.user;",
			"IDENTITY",
		],
		[
			"statement placed between the token and the decision",
			'const account = "error" in auth ? null : auth.user;',
			'const account = "error" in auth ? null : auth.user;\n\tif (account) account.user_metadata = {};',
			"IDENTITY",
		],
		[
			"browser's statement taken as yes",
			"adMeasurement: report.adMeasurement,",
			"adMeasurement: true,",
			"DECISION",
		],
		[
			"creation time of now",
			"createdAt: account.created_at ?? null,",
			"createdAt: new Date().toISOString(),",
			"DECISION",
		],
		[
			"report key hash left out",
			"reportKeyHash: account.user_metadata?.meta_report_key_hash,",
			"reportKeyHash: undefined,",
			"DECISION",
		],
		[
			"creating browser's choice left out",
			"signUpAdMeasurement: account.user_metadata?.ad_measurement,",
			"signUpAdMeasurement: undefined,",
			"DECISION",
		],
		[
			"refusal that falls through",
			"if (!decision.send) return noContent(req);",
			"if (!decision.send) captureWebhookError(new Error('refused'), {}, {});",
			"DECISION",
		],
		[
			"account limit under a key of its own",
			'prefix: "meta-capi-account",',
			'prefix: "meta-capi-signed-in",',
			"ACCOUNT_LIMIT",
		],
		[
			"account limit of two an hour",
			"maxRequests: 1,",
			"maxRequests: 2,",
			"ACCOUNT_LIMIT",
		],
		[
			"account limit that answers with its own 429",
			"if (accountLimited) return noContent(req);",
			"if (accountLimited) return accountLimited;",
			"ACCOUNT_LIMIT",
		],
		[
			"page taken from the Referer",
			"eventSourceUrl: signInPageAddress(config.appUrl),",
			'eventSourceUrl: req.headers.get("referer") ?? signInPageAddress(config.appUrl),',
			"EVENT_MAPPING",
		],
		[
			"address never sent",
			"clientIp: normalizeForwardedIp(getClientIp(req)),",
			"clientIp: null,",
			"EVENT_MAPPING",
		],
		[
			"body read for an account",
			"const decision = decideSignedInRegistration({",
			"const again = await req.json();\n\tconst decision = decideSignedInRegistration({",
			"NOTHING_ELSE_OF_THE_REQUEST",
		],
	])("catches a planted %s", (_what, from, to, pin) => {
		expect(HANDLER.split(from)).toHaveLength(2);
		expect(brokenPins(HANDLER.replace(from, to))).toContain(pin);
	});

	it("answers 204 on every path, and never 401 for a bad token", () => {
		const returns = HANDLER.slice(
			HANDLER.indexOf("export async function reportSignedInRegistration("),
		).match(/\breturn\b[^;]*;/g);
		expect(returns).toEqual([
			"return noContent(req);",
			"return noContent(req);",
			"return noContent(req);",
		]);
		expect(HANDLER).toMatch(
			/new Response\(null, \{ status: 204, headers: getCorsHeaders\(req\) \}\)/,
		);
		expect(HANDLER).not.toMatch(/\b40[0-9]\b|auth\.status|auth\.error/);
	});

	it("sends inside a try of its own and logs a failure as index.ts does, with nothing of the event", () => {
		expect(HANDLER).toContain("body: new URLSearchParams(request.fields)");
		expect(HANDLER).toContain("signal: AbortSignal.timeout(META_TIMEOUT_MS)");
		expect(HANDLER).toMatch(
			/if \(!response\.ok\) \{\s*captureWebhookError\(\s*new Error\(`meta_capi_failed: HTTP \$\{response\.status\}`\),\s*\{ event: "meta_capi_failed", \.\.\.metaReplySummary\(response\.status, reply\) \},\s*\{ event: "meta_capi_failed" \},\s*\);\s*\}\s*\} catch \(err\) \{\s*captureWebhookError\(\s*err,\s*\{ event: "meta_capi_failed", status: 0 \},\s*\{ event: "meta_capi_failed" \},\s*\);\s*\}\s*return noContent\(req\);/,
		);
		expect(count(HANDLER, /captureWebhookError\(/)).toBe(2);
		expect(HANDLER).not.toMatch(/\bconsole\.|\.message\b|access_token|event_id/);
		for (const template of HANDLER.match(/`[^`]*`/g) ?? []) {
			expect(template).not.toMatch(/accessToken|ACCESS_TOKEN/);
		}
	});

	it("reads no environment of its own: index.ts's one validateEnv call covers both modes", () => {
		expect(HANDLER).not.toMatch(/validateEnv|Deno\.env/);
		expect(count(INDEX, /validateEnv\(\{/)).toBe(1);
	});
});

describe("index.ts hands a signed-in report over after its shared checks", () => {
	it("after the per-IP limit, Global Privacy Control and the body's read, and straight into the dialog's report", () => {
		expect(count(INDEX, HAND_OFF)).toBe(1);
		expect(count(INDEX, /reportSignedInRegistration\(/)).toBe(1);
		expect(INDEX).toContain(
			'import { reportSignedInRegistration } from "./signed-in.ts";',
		);
		const order = [
			'if (req.method !== "POST")',
			"const rateLimited = await rateLimit(req, {",
			'if (isGpcSignal(req.headers.get("sec-gpc"))) return noContent(req);',
			"await req.text()",
			"const signedIn = readSignedInReport(body);",
			"const report = readRegistrationReport(body, env.NEXT_PUBLIC_APP_URL);",
		].map((step) => INDEX.indexOf(step));
		expect(order.every((index) => index > -1)).toBe(true);
		expect(order).toEqual([...order].sort((a, b) => a - b));
	});

	it("awaits the hand-off inside the handler's try, so a throw there answers the 500", () => {
		const tryAt = INDEX.indexOf("\ttry {\n\t\tconst env = validateEnv({");
		const catchAt = INDEX.indexOf(
			'return errorResponse(req, 500, err, { action: "meta_capi" });',
		);
		const handOff = INDEX.indexOf("return await reportSignedInRegistration(");
		expect(tryAt).toBeGreaterThan(-1);
		expect(handOff).toBeGreaterThan(tryAt);
		expect(catchAt).toBeGreaterThan(handOff);
	});

	it("catches the hand-off moved above Global Privacy Control", () => {
		const gpc =
			'if (isGpcSignal(req.headers.get("sec-gpc"))) return noContent(req);';
		const read = "const signedIn = readSignedInReport(body);";
		const planted = INDEX.replace(read, "").replace(gpc, `${read}\n\t\t${gpc}`);
		expect(planted).not.toBe(INDEX);
		expect(count(planted, HAND_OFF)).toBe(0);
	});
});
