/**
 * The Meta Conversions API sign-up event (pre-campaign fix list P0-1),
 * `_shared/meta-capi-event.ts` run for real: what the `meta-capi` function
 * believes of an untrusted body (an account id, a report key, Meta's two
 * cookies and a page on the app's own origin, nothing else), when it sends
 * (the identity rule in decideRegistration, the report key included), what it
 * sends (the email and account id hashed, the event id derived from the
 * account) and where the token goes (a form field, never the URL).
 *
 * The parity block runs the browser's half too (`#lib/analytics/meta-pixel`):
 * both copies must carry the same event name, custom data and event id, both
 * must apply the same ten-minute bound, and the report key the browser makes
 * must hash to what the server checks, or Meta counts a sign-up twice, counts
 * one for an account that is not new, or never gets the server copy. Hashes
 * are checked against node:crypto, an implementation of SHA-256 independent
 * of the one tested.
 */

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	registrationReportKey,
	sendMetaPageView,
	trackRegistration,
} from "#lib/analytics/meta-pixel";
import {
	buildRegistrationEvent,
	decideRegistration,
	isGpcSignal,
	isRecentAccount,
	metaEventsRequest,
	metaReplySummary,
	newRegistrationReportKey,
	REGISTRATION_CUSTOM_DATA,
	REGISTRATION_EVENT_NAME,
	readRegistrationReport,
	readReportKeyHash,
	registrationEventId,
} from "../_shared/meta-capi-event";
import { timingSafeEqualStr } from "../_shared/timing-safe";

const sha256 = (text: string) =>
	createHash("sha256").update(text).digest("hex");

const USER = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const OTHER_USER = "9b2e4c1a-7d3f-4e8b-a6c2-1f0e9d8c7b6a";
const APP = "https://tenantflow.app";
const NOW = Date.parse("2026-12-20T18:00:00.000Z");
const MINUTE = 60_000;
const UA =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const FBP = "fb.1.1766253600000.1116446470";
const FBC = "fb.1.1766253600000.IwAR2F4-dbP0l7Mn1IawQQGCINEz7PYXQvwjNwB";
/** A report key as the sign-up dialog makes one: 32 bytes as lowercase hex. */
const KEY = "a1".repeat(32);
/** Another browser's key. */
const OTHER_KEY = "b2".repeat(32);

/** An ISO timestamp `ms` before NOW. */
const ago = (ms: number) => new Date(NOW - ms).toISOString();

type Facts = Parameters<typeof decideRegistration>[0];
type Account = NonNullable<Facts["account"]>;

/** A brand-new, unconfirmed account that kept the hash of KEY. */
function account(overrides: Partial<Account> = {}): Account {
	return {
		id: USER,
		email: "owner@example.com",
		createdAt: ago(30_000),
		emailConfirmedAt: null,
		adMeasurement: true,
		reportKeyHash: sha256(KEY),
		...overrides,
	};
}

/** That account reported without a token, with its key: the confirmation-on path. */
function facts(overrides: Partial<Facts> = {}): Facts {
	return {
		reportedUserId: USER,
		reportKey: KEY,
		account: account(),
		bearerUserId: null,
		userAgent: UA,
		nowMs: NOW,
		...overrides,
	};
}

/** decideRegistration with the production compare. */
const decide = (input: Facts) => decideRegistration(input, timingSafeEqualStr);

describe("readRegistrationReport believes only an account id, a report key, Meta's cookies and the page", () => {
	const body = {
		user_id: USER,
		report_key: KEY,
		event_source_url: `${APP}/pricing?utm_source=facebook#plans`,
		fbp: FBP,
		fbc: FBC,
	};

	it("reads a well-formed report, keeping the page without its query or fragment", () => {
		expect(readRegistrationReport(body, APP)).toEqual({
			userId: USER,
			reportKey: KEY,
			fbp: FBP,
			fbc: FBC,
			eventSourceUrl: `${APP}/pricing`,
		});
	});

	it("reads a report that carries no report key, or a null one, as having none", () => {
		const withoutKey = {
			user_id: USER,
			event_source_url: body.event_source_url,
			fbp: FBP,
			fbc: FBC,
		};
		expect(readRegistrationReport(withoutKey, APP)?.reportKey).toBeNull();
		expect(
			readRegistrationReport({ ...body, report_key: null }, APP)?.reportKey,
		).toBeNull();
	});

	it("ignores an event id and an email address in the body", () => {
		const report = readRegistrationReport(
			{ ...body, event_id: "attacker-chosen", email: "victim@example.com" },
			APP,
		);
		expect(report).toEqual(readRegistrationReport(body, APP));
		expect(JSON.stringify(report)).not.toContain("attacker-chosen");
		expect(JSON.stringify(report)).not.toContain("victim@example.com");
	});

	it("drops a malformed cookie instead of rejecting the report", () => {
		expect(
			readRegistrationReport({ ...body, fbp: "not-a-cookie", fbc: 42 }, APP),
		).toMatchObject({ fbp: null, fbc: null });
		expect(
			readRegistrationReport({ ...body, fbp: `fb.1.1.${"x".repeat(600)}` }, APP)
				?.fbp,
		).toBeNull();
	});

	it.each([
		["a body that is not an object", null],
		["an account id that is not a UUID", { ...body, user_id: "owner-1" }],
		["no page", { ...body, event_source_url: undefined }],
		[
			"a page on another origin",
			{ ...body, event_source_url: "https://tenantflow.app.example.com/pricing" },
		],
		["a page that is not a URL", { ...body, event_source_url: "/pricing" }],
		[
			"a report key in uppercase hex",
			{ ...body, report_key: KEY.toUpperCase() },
		],
		["a report key one digit short", { ...body, report_key: KEY.slice(1) }],
		["a report key that is not a string", { ...body, report_key: 42 }],
	])("rejects %s", (_name, input) => {
		expect(readRegistrationReport(input, APP)).toBeNull();
	});
});

describe("readReportKeyHash reads only a 64-digit lowercase hex hash from the account", () => {
	it.each([
		["a hash", sha256(KEY), sha256(KEY)],
		["a hash in uppercase", sha256(KEY).toUpperCase(), null],
		["a string one digit short", sha256(KEY).slice(1), null],
		["a number", 42, null],
		["nothing", undefined, null],
	])("%s", (_name, value, read) => {
		expect(readReportKeyHash(value)).toBe(read);
	});
});

describe("newRegistrationReportKey", () => {
	it("makes 32 random bytes as hex, and their SHA-256 for the account", async () => {
		const first = await newRegistrationReportKey();
		const second = await newRegistrationReportKey();
		expect(first.key).toMatch(/^[0-9a-f]{64}$/);
		expect(first.hash).toBe(sha256(first.key));
		expect(readReportKeyHash(first.hash)).toBe(first.hash);
		expect(second.key).not.toBe(first.key);
	});
});

describe("decideRegistration believes the body's account id only for the account just created", () => {
	it("sends for an unconfirmed account under ten minutes old, with no token and the account's report key", async () => {
		expect(await decide(facts())).toEqual({
			send: true,
			email: "owner@example.com",
			userAgent: UA,
		});
	});

	it("refuses a confirmed account that comes with no token", async () => {
		expect(
			await decide(
				facts({ account: account({ emailConfirmedAt: ago(10_000) }) }),
			),
		).toEqual({ send: false, reason: "confirmed_without_bearer" });
	});

	it("sends for a confirmed account whose own token comes with it", async () => {
		expect(
			(
				await decide(
					facts({
						account: account({ emailConfirmedAt: ago(10_000) }),
						bearerUserId: USER,
					}),
				)
			).send,
		).toBe(true);
	});

	it("refuses a token for another account", async () => {
		expect(await decide(facts({ bearerUserId: OTHER_USER }))).toEqual({
			send: false,
			reason: "identity_mismatch",
		});
	});

	it("refuses an account older than ten minutes, with or without a token", async () => {
		const old = account({ createdAt: ago(10 * MINUTE + 1000) });
		expect(await decide(facts({ account: old }))).toEqual({
			send: false,
			reason: "too_old",
		});
		expect(await decide(facts({ account: old, bearerUserId: USER }))).toEqual(
			{ send: false, reason: "too_old" },
		);
	});

	it("refuses a missing account, and one that is not the account reported", async () => {
		expect(await decide(facts({ account: null }))).toEqual({
			send: false,
			reason: "no_account",
		});
		expect(await decide(facts({ reportedUserId: OTHER_USER }))).toEqual({
			send: false,
			reason: "no_account",
		});
	});

	it("refuses an account whose creating browser did not allow ad measurement, with or without a token", async () => {
		const optedOut = account({ adMeasurement: false });
		expect(await decide(facts({ account: optedOut }))).toEqual({
			send: false,
			reason: "measurement_off",
		});
		expect(
			await decide(
				facts({
					account: { ...optedOut, emailConfirmedAt: ago(10_000) },
					bearerUserId: USER,
				}),
			),
		).toEqual({ send: false, reason: "measurement_off" });
	});

	it("refuses without a user agent, which Meta requires for a website event", async () => {
		expect(await decide(facts({ userAgent: null }))).toEqual({
			send: false,
			reason: "no_user_agent",
		});
	});
});

describe("decideRegistration believes a report without a token only from the browser that made the account's report key", () => {
	// Supabase Auth answers a repeated sign-up for an unconfirmed address with
	// that account, its id and metadata included (v2.200.0 signup.go), so the
	// account id and the key's hash are no secret; the key is.
	it("refuses a report without a token that carries no report key", async () => {
		expect(await decide(facts({ reportKey: null }))).toEqual({
			send: false,
			reason: "report_key_mismatch",
		});
	});

	it("refuses a report without a token whose key is not the account's", async () => {
		expect(await decide(facts({ reportKey: OTHER_KEY }))).toEqual({
			send: false,
			reason: "report_key_mismatch",
		});
	});

	it("refuses a report without a token for an account that kept no key hash, whatever key it carries", async () => {
		const keptNone = account({ reportKeyHash: null });
		expect(await decide(facts({ account: keptNone }))).toEqual({
			send: false,
			reason: "report_key_mismatch",
		});
		expect(
			await decide(facts({ account: keptNone, reportKey: null })),
		).toEqual({ send: false, reason: "report_key_mismatch" });
	});

	it("needs no report key with the account's own token, confirmed or not", async () => {
		for (const emailConfirmedAt of [null, ago(10_000)]) {
			expect(
				(
					await decide(
						facts({
							reportKey: null,
							account: account({ emailConfirmedAt, reportKeyHash: null }),
							bearerUserId: USER,
						}),
					)
				).send,
			).toBe(true);
		}
	});

	it("compares the key's hash with the account's through the compare it is given", async () => {
		const compare = vi.fn(timingSafeEqualStr);
		expect((await decideRegistration(facts(), compare)).send).toBe(true);
		expect(compare).toHaveBeenCalledTimes(1);
		expect(compare).toHaveBeenCalledWith(sha256(KEY), sha256(KEY));
		// The compare decides: one that never matches refuses the right key.
		expect(await decideRegistration(facts(), () => false)).toEqual({
			send: false,
			reason: "report_key_mismatch",
		});
	});
});

describe("isRecentAccount: ten minutes either side of now", () => {
	it.each([
		["created just now", ago(0), true],
		["9:59.999 ago", ago(10 * MINUTE - 1), true],
		["exactly ten minutes ago", ago(10 * MINUTE), true],
		["10:00.001 ago", ago(10 * MINUTE + 1), false],
		["a year ago", ago(365 * 24 * 60 * MINUTE), false],
		["9:59 ahead (a clock running behind)", ago(-(10 * MINUTE - 1000)), true],
		["10:01 ahead", ago(-(10 * MINUTE + 1000)), false],
		["not a date", "yesterday", false],
		["missing", undefined, false],
	])("%s: %s", (_name, createdAt, recent) => {
		expect(isRecentAccount(createdAt, NOW)).toBe(recent);
	});
});

describe("buildRegistrationEvent", () => {
	const input = {
		userId: USER,
		email: "  John@Example.COM ",
		userAgent: UA,
		clientIp: "203.0.113.7",
		fbp: FBP,
		fbc: FBC,
		eventSourceUrl: `${APP}/pricing`,
		nowMs: NOW + 999,
	};

	it("hashes the trimmed, lowercased email and the account id; derives the event id", async () => {
		const event = await buildRegistrationEvent(input);
		expect(event).toEqual({
			event_name: "CompleteRegistration",
			event_time: Math.floor(NOW / 1000),
			event_id: sha256(`registration:${USER}`),
			action_source: "website",
			event_source_url: `${APP}/pricing`,
			user_data: {
				em: [sha256("john@example.com")],
				external_id: [sha256(USER)],
				client_user_agent: UA,
				client_ip_address: "203.0.113.7",
				fbp: FBP,
				fbc: FBC,
			},
			custom_data: { status: true, content_name: "trial_started" },
		});
	});

	it("sends no IP address or cookie it does not have", async () => {
		const event = await buildRegistrationEvent({
			...input,
			clientIp: null,
			fbp: null,
			fbc: null,
		});
		expect(Object.keys(event.user_data).sort()).toEqual([
			"client_user_agent",
			"em",
			"external_id",
		]);
	});

	it("derives the event id from the account alone", async () => {
		expect(await registrationEventId(USER)).toBe(
			sha256(`registration:${USER}`),
		);
		expect(await registrationEventId(USER)).not.toBe(
			await registrationEventId(OTHER_USER),
		);
	});
});

describe("metaEventsRequest keeps the access token out of the URL", () => {
	it("posts to the dataset's events edge, the token a form field", async () => {
		const event = await buildRegistrationEvent({
			userId: USER,
			email: "owner@example.com",
			userAgent: UA,
			clientIp: null,
			fbp: null,
			fbc: null,
			eventSourceUrl: `${APP}/pricing`,
			nowMs: NOW,
		});
		const request = metaEventsRequest(event, {
			pixelId: "1221071196013437",
			accessToken: "EAAB-fixture-token",
			testEventCode: null,
		});
		expect(request.url).toBe(
			"https://graph.facebook.com/v27.0/1221071196013437/events",
		);
		expect(request.url).not.toContain("EAAB-fixture-token");
		expect(request.url).not.toContain("access_token");
		expect(Object.fromEntries(request.fields)).toEqual({
			data: JSON.stringify([event]),
			access_token: "EAAB-fixture-token",
		});
		expect(
			Object.fromEntries(
				metaEventsRequest(event, {
					pixelId: "1221071196013437",
					accessToken: "EAAB-fixture-token",
					testEventCode: "TEST12345",
				}).fields,
			).test_event_code,
		).toBe("TEST12345");
	});

	it("refuses a dataset id that is not a number", async () => {
		const event = await buildRegistrationEvent({
			userId: USER,
			email: "owner@example.com",
			userAgent: UA,
			clientIp: null,
			fbp: null,
			fbc: null,
			eventSourceUrl: `${APP}/pricing`,
			nowMs: NOW,
		});
		expect(() =>
			metaEventsRequest(event, {
				pixelId: "../me/accounts?x=",
				accessToken: "t",
				testEventCode: null,
			}),
		).toThrow("META_PIXEL_ID is not a numeric dataset id");
	});
});

describe("metaReplySummary logs a failure's status, code and trace id, never its message", () => {
	it("keeps only those fields", () => {
		const summary = metaReplySummary(400, {
			error: {
				message: "Invalid parameter: owner@example.com",
				type: "OAuthException",
				code: 100,
				error_subcode: 2804003,
				fbtrace_id: "AbC123",
			},
		});
		expect(summary).toEqual({
			status: 400,
			error_code: 100,
			error_subcode: 2804003,
			fbtrace_id: "AbC123",
		});
		expect(JSON.stringify(summary)).not.toContain("owner@example.com");
	});

	it("copes with a reply that is not Meta's shape", () => {
		expect(metaReplySummary(502, "Bad Gateway")).toEqual({
			status: 502,
			error_code: null,
			error_subcode: null,
			fbtrace_id: null,
		});
	});
});

describe("isGpcSignal", () => {
	it.each([
		["1", true],
		[" 1 ", true],
		["0", false],
		[null, false],
	])("Sec-GPC %j -> %s", (value, on) => {
		expect(isGpcSignal(value)).toBe(on);
	});
});

describe("parity: the browser's copy and the server's copy of the sign-up", () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1221071196013437");
		vi.spyOn(Date, "now").mockReturnValue(NOW);
		fetchMock
			.mockReset()
			.mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal("fetch", fetchMock);
		window.localStorage.clear();
		delete window.fbq;
		delete window._fbq;
		// The pixel the public page loaded, so the browser event has an fbq.
		sendMetaPageView();
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	/** The CompleteRegistration call that reached the browser's fbq, or undefined. */
	const browserEvent = () =>
		window.fbq?.queue.find(
			(call) => call[0] === "track" && call[1] === "CompleteRegistration",
		);

	it("carry the same event name, custom data and event id", async () => {
		trackRegistration({
			userId: USER,
			createdAt: ago(5000),
			accessToken: null,
			reportKey: KEY,
		});
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		const server = await buildRegistrationEvent({
			userId: USER,
			email: "owner@example.com",
			userAgent: UA,
			clientIp: null,
			fbp: null,
			fbc: null,
			eventSourceUrl: `${APP}/pricing`,
			nowMs: NOW,
		});
		expect(browserEvent()).toEqual([
			"track",
			server.event_name,
			server.custom_data,
			{ eventID: server.event_id },
		]);
		expect(server.event_name).toBe(REGISTRATION_EVENT_NAME);
		expect(server.custom_data).toEqual({ ...REGISTRATION_CUSTOM_DATA });
		expect(REGISTRATION_CUSTOM_DATA).toEqual({
			status: true,
			content_name: "trial_started",
		});
	});

	it.each([
		["9:59 old", 10 * MINUTE - 1000, true],
		["10:01 old", 10 * MINUTE + 1000, false],
	])("apply the same ten-minute bound: an account %s is sent by both or neither", async (_name, age, sent) => {
		const digest = vi.spyOn(crypto.subtle, "digest");
		trackRegistration({
			userId: USER,
			createdAt: ago(age),
			accessToken: null,
			reportKey: KEY,
		});
		if (sent) {
			await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		} else {
			// The report's first await is its event id's digest, and every
			// refusal returns before it: a report that has not asked for one by
			// now has already returned, and can send nothing later.
			expect(digest).not.toHaveBeenCalled();
			expect(fetchMock).not.toHaveBeenCalled();
		}
		expect(browserEvent() !== undefined).toBe(sent);
		expect(
			(await decide(facts({ account: account({ createdAt: ago(age) }) }))).send,
		).toBe(sent);
	});

	it("derive the same report key hash: the server sends for the key the browser made, and only that key", async () => {
		const made = await registrationReportKey();
		if (!made) throw new Error("the browser made no report key");
		expect(made.key).toMatch(/^[0-9a-f]{64}$/);
		expect(made.hash).toBe(sha256(made.key));
		const keptByTheAccount = account({ reportKeyHash: made.hash });
		expect(
			(await decide(facts({ reportKey: made.key, account: keptByTheAccount })))
				.send,
		).toBe(true);
		const anotherBrowsers = await registrationReportKey();
		expect(
			await decide(
				facts({
					reportKey: anotherBrowsers?.key ?? null,
					account: keptByTheAccount,
				}),
			),
		).toEqual({ send: false, reason: "report_key_mismatch" });
	});
});
