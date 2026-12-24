/**
 * The Meta Conversions API sign-up event (pre-campaign fix list P0-1).
 *
 * ONE DEFINITION FOR BOTH SENDERS. The browser (`src/lib/analytics/meta-pixel.ts`)
 * reads the event name, its custom data, the account-age rule, the event id
 * and the report key from this file, and `meta-capi/index.ts` builds and
 * checks the server copy from the same values. Meta keeps one of the two
 * copies because both carry the same event_name and event_id, and neither
 * side can drift from the other.
 *
 * A DEPENDENCY-FREE LEAF, like `rate-limit-decision.ts`: no import, and no
 * runtime global but the ones Deno, Node and every browser share
 * (`crypto.subtle`, `crypto.getRandomValues`, `TextEncoder`, `URL`). That is
 * what lets Vitest run it (`__tests__/meta-capi-event.test.ts`) and the Next
 * bundle import it. Do not add an import: the one dependency the decision
 * needs, a constant-time compare, is a parameter (decideRegistration).
 *
 * THE REQUEST BODY IS UNTRUSTED: anyone can post it. Only an account id, the
 * report key, Meta's two cookies and the page address are read from it. An
 * event id, an email address or anything else in it is ignored: the event id
 * is derived here from the account, and the email comes from the account the
 * admin API returns.
 *
 * TWO REPORTS. The sign-up dialog's (`readRegistrationReport`,
 * `decideRegistration`) names the account it has just created. A signed-in
 * browser's (`readSignedInReport`, `decideSignedInRegistration`) names none:
 * it is for an account created with Google sign-in, which the dialog never
 * saw, and its account is the one the session token verifies. Both build the
 * same event (`buildRegistrationEvent`), under the same event id.
 */

/** The Graph API version the event is posted to. Bump it when Meta retires it. */
const META_GRAPH_VERSION = "v27.0";

/** The standard event a new account sends, from the browser and from the server. */
export const REGISTRATION_EVENT_NAME = "CompleteRegistration";

/**
 * The event's custom data, the same in both copies. `status` is the Boolean
 * Meta's pixel reference lists for CompleteRegistration; `content_name` says
 * what the registration started.
 */
export const REGISTRATION_CUSTOM_DATA: Readonly<{
	status: boolean;
	content_name: string;
}> = Object.freeze({ status: true, content_name: "trial_started" });

/**
 * How far an account's creation time may be from now for its sign-up to be
 * reported: the sign-up dialog reports it as soon as the account exists, so
 * ten minutes covers a slow network and a clock that is a little off, and an
 * account older than that is not a new one.
 */
const REGISTRATION_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Whether an account created at `createdAt` (ISO 8601) counts as new at
 * `nowMs`. Either side of now counts, so a browser clock that runs behind
 * does not turn a new account away; a missing or unreadable time is not new.
 */
export function isRecentAccount(
	createdAt: string | null | undefined,
	nowMs: number,
): boolean {
	return createdWithin(createdAt, nowMs, REGISTRATION_MAX_AGE_MS);
}

/** Whether `createdAt` (ISO 8601) is a readable time at most `maxAgeMs` from `nowMs`, either side. */
function createdWithin(
	createdAt: string | null | undefined,
	nowMs: number,
	maxAgeMs: number,
): boolean {
	if (typeof createdAt !== "string") return false;
	const created = Date.parse(createdAt);
	if (Number.isNaN(created)) return false;
	return Math.abs(nowMs - created) <= maxAgeMs;
}

/**
 * How long after its creation an account's own signed-in browser may still
 * report its sign-up, and claim its campaign record: an account created with
 * Google sign-in is reported from its first signed-in page load, minutes
 * after the redirect back from Google. An hour covers a slow first visit; an
 * account older than that is not a new one. The database holds the same hour
 * for the record (`claim_signup_attribution`).
 */
const FIRST_SIGN_IN_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * Whether an account created at `createdAt` (ISO 8601) is in its first hour
 * at `nowMs`. Either side of now counts, as in `isRecentAccount`; a missing
 * or unreadable time is not.
 */
export function isFirstHourAccount(
	createdAt: string | null | undefined,
	nowMs: number,
): boolean {
	return createdWithin(createdAt, nowMs, FIRST_SIGN_IN_MAX_AGE_MS);
}

/** `bytes` as lowercase hex. */
function hex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
		"",
	);
}

/** Lowercase hex SHA-256 of `text`, UTF-8 encoded. */
async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return hex(new Uint8Array(digest));
}

/** 64 lowercase hex digits: a report key, and the SHA-256 the account keeps of it. */
const HEX_256 = /^[0-9a-f]{64}$/;

/** A report key, and the hash of it that the new account keeps. */
export interface RegistrationReportKey {
	/** 32 random bytes as lowercase hex. Only the browser's report carries it. */
	key: string;
	/** The key's lowercase hex SHA-256, saved as `meta_report_key_hash`. */
	hash: string;
}

/**
 * A new report key, which the sign-up dialog makes in the browser before it
 * creates the account (decideRegistration says why the account keeps only
 * its hash).
 */
export async function newRegistrationReportKey(): Promise<RegistrationReportKey> {
	const key = hex(crypto.getRandomValues(new Uint8Array(32)));
	return { key, hash: await sha256Hex(key) };
}

/**
 * The report key hash an account's user metadata holds
 * (`meta_report_key_hash`), or null when it holds none, or something that is
 * not one.
 */
export function readReportKeyHash(value: unknown): string | null {
	return typeof value === "string" && HEX_256.test(value) ? value : null;
}

/**
 * The sign-up event's id: the hex SHA-256 of `registration:<user id>`. The
 * browser and the server derive it from the account, so both copies carry the
 * same id without either one sending it to the other. Meta documents dropping
 * the later of a browser copy and a server copy that share it; it documents
 * no such rule for two copies from the same side, so repeats of the server
 * copy are bounded by `meta-capi` itself: one send per account per clock
 * hour, which is at most two for an account reportable for ten minutes.
 */
export function registrationEventId(userId: string): Promise<string> {
	return sha256Hex(`registration:${userId}`);
}

const MAX_URL_LENGTH = 2048;
const MAX_COOKIE_LENGTH = 512;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** `fb.<subdomain index>.<creation time>.<value>`, Meta's shape for _fbp and _fbc. */
const META_COOKIE = /^fb\.\d\.\d+\.[!-~]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A well-formed _fbp or _fbc value, or null (a malformed one is dropped, not rejected). */
function metaCookie(value: unknown): string | null {
	return typeof value === "string" &&
		value.length <= MAX_COOKIE_LENGTH &&
		META_COOKIE.test(value)
		? value
		: null;
}

/** The page address on the app's own origin, without its query or fragment, or null. */
function pageAddress(value: unknown, appUrl: string): string | null {
	if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return null;
	try {
		const page = new URL(value);
		return page.origin === new URL(appUrl).origin
			? `${page.origin}${page.pathname}`
			: null;
	} catch {
		return null;
	}
}

/** A body's report key: null when it has none, undefined when it is malformed. */
function reportKeyOf(value: unknown): string | null | undefined {
	if (value === undefined || value === null) return null;
	return typeof value === "string" && HEX_256.test(value) ? value : undefined;
}

interface RegistrationReport {
	/** The account the browser says it just created; believed only as decideRegistration allows. */
	userId: string;
	/** The report key the sign-up dialog made for that account, or null. */
	reportKey: string | null;
	fbp: string | null;
	fbc: string | null;
	eventSourceUrl: string;
}

/**
 * The browser's report, validated, or null when it is not one: the account id
 * must be a UUID, a report key, when there is one, 64 lowercase hex digits,
 * and the page must be on the app's origin (`appUrl`).
 */
export function readRegistrationReport(
	body: unknown,
	appUrl: string,
): RegistrationReport | null {
	if (!isRecord(body)) return null;
	const userId = body.user_id;
	if (typeof userId !== "string" || !UUID.test(userId)) return null;
	const reportKey = reportKeyOf(body.report_key);
	if (reportKey === undefined) return null;
	const eventSourceUrl = pageAddress(body.event_source_url, appUrl);
	if (eventSourceUrl === null) return null;
	return {
		userId,
		reportKey,
		fbp: metaCookie(body.fbp),
		fbc: metaCookie(body.fbc),
		eventSourceUrl,
	};
}

interface RegistrationAccount {
	id: string;
	email: string | null;
	createdAt: string | null;
	emailConfirmedAt: string | null;
	/**
	 * Whether the browser that created the account allowed ad measurement at
	 * that moment: the `ad_measurement` flag the sign-up dialog saves in the
	 * account's user metadata.
	 */
	adMeasurement: boolean;
	/**
	 * The hash of the report key the sign-up dialog made for the account
	 * (`meta_report_key_hash` in its user metadata), or null when it saved none.
	 */
	reportKeyHash: string | null;
}

interface RegistrationFacts {
	/** The account id the body names. */
	reportedUserId: string;
	/** The report key the body carries, or null. */
	reportKey: string | null;
	/** That account as the admin API returned it, or null when there is none. */
	account: RegistrationAccount | null;
	/** The user a valid Bearer token belongs to; null without one, or when it does not verify. */
	bearerUserId: string | null;
	userAgent: string | null;
	nowMs: number;
}

type RegistrationDecision =
	| { send: true; email: string; userAgent: string }
	| {
			send: false;
			reason:
				| "no_account"
				| "identity_mismatch"
				| "confirmed_without_bearer"
				| "report_key_mismatch"
				| "measurement_off"
				| "too_old"
				| "no_email"
				| "no_user_agent";
	  };

/**
 * Whether `key` hashes to `storedHash`. Never true when either is missing:
 * two empty strings are equal to any compare.
 */
async function reportKeyMatches(
	key: string | null,
	storedHash: string | null,
	compare: (a: string, b: string) => boolean,
): Promise<boolean> {
	if (key === null || storedHash === null) return false;
	return compare(await sha256Hex(key), storedHash);
}

/**
 * Whether to send Meta the server copy of a sign-up, and the account's email
 * and the browser's user agent when it does.
 *
 * The account id comes from the body, the one place an Edge Function here
 * takes an identity from one (CLAUDE.md: "never identity from the body"),
 * because a new account has no session while email confirmation is on. So it
 * is believed only for the account the sign-up dialog has just created:
 * - without a Bearer token, the account must still be unconfirmed, and the
 *   report must carry the key whose hash the account keeps (`reportKeyHash`);
 * - a Bearer token must belong to that same account;
 * - either way the account must be new (`isRecentAccount`).
 * Whoever reports it, a sign-up is sent only when the browser that created
 * the account allowed ad measurement then (`adMeasurement`): Global Privacy
 * Control or a "no" under Your Privacy Choices in that browser keeps it from
 * Meta, and a request's own Sec-GPC header cannot speak for the account.
 * Meta requires the user agent for a website event, and the email is what it
 * matches on.
 *
 * ONLY THE BROWSER THAT CREATED THE ACCOUNT CAN REPORT IT WITHOUT A TOKEN.
 * The sign-up dialog makes a random report key (`newRegistrationReportKey`),
 * saves its hash with the new account and puts the key itself in the report.
 * The account keeps only the hash because Supabase Auth hands an unconfirmed
 * account back to whoever signs up again with its address: v2.200.0's signup
 * handler (internal/api/signup.go) does not update an existing unconfirmed
 * user ("do not update the user because we can't be sure of their claimed
 * identity"), and it answers with that user, its id and user metadata
 * included. Anyone who knows a new owner's address can read the account id
 * and the hash that way; only the browser that made the key holds the key.
 *
 * @param compare a constant-time string equality: `timingSafeEqualStr`
 * (`./timing-safe.ts`) in production, injected so this leaf keeps no import,
 * as `decideForwardedClientIp` (`./rate-limit-decision.ts`) does. The
 * contract test pins the production call site to it.
 */
export async function decideRegistration(
	facts: RegistrationFacts,
	compare: (a: string, b: string) => boolean,
): Promise<RegistrationDecision> {
	const { account, bearerUserId } = facts;
	if (account === null || account.id !== facts.reportedUserId) {
		return { send: false, reason: "no_account" };
	}
	if (bearerUserId !== null && bearerUserId !== account.id) {
		return { send: false, reason: "identity_mismatch" };
	}
	if (bearerUserId === null && account.emailConfirmedAt) {
		return { send: false, reason: "confirmed_without_bearer" };
	}
	if (
		bearerUserId === null &&
		!(await reportKeyMatches(facts.reportKey, account.reportKeyHash, compare))
	) {
		return { send: false, reason: "report_key_mismatch" };
	}
	if (!account.adMeasurement) return { send: false, reason: "measurement_off" };
	if (!isRecentAccount(account.createdAt, facts.nowMs)) {
		return { send: false, reason: "too_old" };
	}
	if (!account.email) return { send: false, reason: "no_email" };
	if (!facts.userAgent) return { send: false, reason: "no_user_agent" };
	return { send: true, email: account.email, userAgent: facts.userAgent };
}

/**
 * The report a signed-in browser makes for its own new account: the second
 * mode of `meta-capi`, for an account created with Google sign-in, which the
 * sign-up dialog never saw. It names no account. The account is the one the
 * request's session token verifies, and nothing else.
 */
export interface SignedInReport {
	/**
	 * Whether the reporting browser allows ad measurement now: no Global
	 * Privacy Control, no "no" under Your Privacy Choices (the pixel's own
	 * test, `adTrackingAllowed`). An account made through Google kept no such
	 * choice at sign-up, so the browser states it with the report.
	 */
	adMeasurement: boolean;
	fbp: string | null;
	fbc: string | null;
}

/**
 * A signed-in browser's report, or null when the body is not one: it must
 * state `ad_measurement` as a Boolean and must NOT name an account. A body
 * with a `user_id` is the sign-up dialog's report (`readRegistrationReport`),
 * whatever else it holds, so nothing changes for it. A page address in the
 * body is ignored: the function sends the sign-in page's (`signInPageAddress`).
 */
export function readSignedInReport(body: unknown): SignedInReport | null {
	if (!isRecord(body) || "user_id" in body) return null;
	if (typeof body.ad_measurement !== "boolean") return null;
	return {
		adMeasurement: body.ad_measurement,
		fbp: metaCookie(body.fbp),
		fbc: metaCookie(body.fbc),
	};
}

/**
 * The page a signed-in report is sent for: the sign-in page on the app's own
 * origin, where an account made with Google sign-in was created. Never the
 * page the browser is on, which is the owner's dashboard.
 */
export function signInPageAddress(appUrl: string): string {
	return `${new URL(appUrl).origin}/login`;
}

interface SignedInFacts {
	/** What the browser stated (`SignedInReport.adMeasurement`). */
	adMeasurement: boolean;
	/** The account the session token verifies; null when it verifies none. */
	account: {
		id: string;
		email: string | null;
		createdAt: string | null;
		/** `meta_report_key_hash` in the account's user metadata, as it is. */
		reportKeyHash: unknown;
		/** `ad_measurement` in the account's user metadata, as it is. */
		signUpAdMeasurement: unknown;
	} | null;
	userAgent: string | null;
	nowMs: number;
}

type SignedInDecision =
	| { send: true; userId: string; email: string; userAgent: string }
	| {
			send: false;
			reason:
				| "no_session"
				| "reported_at_sign_up"
				| "measurement_off"
				| "too_old"
				| "no_email"
				| "no_user_agent";
	  };

/**
 * Whether to send Meta the sign-up of the account a session token verifies,
 * and that account's id and email and the browser's user agent when it does.
 *
 * The identity is the token's and nothing else: a token that verifies no
 * user sends nothing. The account must be in its first hour
 * (`isFirstHourAccount`). It must not be one the sign-up dialog made a report
 * key for (`meta_report_key_hash`): that sign-up was the dialog's to report,
 * under the other mode's rules, and this mode must not add a copy. And ad
 * measurement must be allowed twice over: by the browser reporting now, and
 * not refused by the browser that created the account (the `ad_measurement`
 * flag the sign-up dialog saves; an account made with Google has none). User
 * metadata is the user's own to edit, so the two metadata checks bind honest
 * browsers only; what an edit could gain is a copy of the editor's own
 * sign-up, which the per-account limit in `meta-capi` bounds.
 */
export function decideSignedInRegistration(
	facts: SignedInFacts,
): SignedInDecision {
	const { account } = facts;
	if (account === null) return { send: false, reason: "no_session" };
	if (account.reportKeyHash !== undefined && account.reportKeyHash !== null) {
		return { send: false, reason: "reported_at_sign_up" };
	}
	if (!facts.adMeasurement || account.signUpAdMeasurement === false) {
		return { send: false, reason: "measurement_off" };
	}
	if (!isFirstHourAccount(account.createdAt, facts.nowMs)) {
		return { send: false, reason: "too_old" };
	}
	if (!account.email) return { send: false, reason: "no_email" };
	if (!facts.userAgent) return { send: false, reason: "no_user_agent" };
	return {
		send: true,
		userId: account.id,
		email: account.email,
		userAgent: facts.userAgent,
	};
}

/**
 * What a payment event carries (phase 66.8, CAMP-04). It comes from a Stripe
 * webhook with no browser behind it, so it has no page, IP address, browser
 * type or cookie: `system_generated` is Meta's action source for that, and the
 * hashed email is all it is matched on.
 */
interface MetaBillingEvent {
	event_name: "StartTrial" | "Subscribe";
	event_time: number;
	event_id: string;
	action_source: "system_generated";
	user_data: { em: string[] };
	custom_data?: { value: number; currency: "USD" };
}

/** A billing step to report, with what makes it unique. */
export type BillingStep =
	| { name: "StartTrial"; subscriptionId: string }
	| {
			name: "Subscribe";
			userId: string;
			/** Dollars paid, sales tax excluded. */
			value: number;
	  };

/**
 * The email a billing event may be matched on, or null when it must not be
 * sent: only an account whose saved choice is a yes (`ad_measurement` true in
 * its user metadata) is reported. An account with no saved choice, such as a
 * Google sign-up, is not. The app turns a yes into a no when the owner's
 * browser refuses (`#components/analytics/ad-choice-sync`).
 */
export function billingEventEmail(
	account: {
		email?: string | null;
		user_metadata?: Record<string, unknown> | null;
	} | null,
): string | null {
	if (account?.user_metadata?.ad_measurement !== true) return null;
	return account.email || null;
}

/** The Meta event for a billing step. A repeat of the same step has the same id. */
export async function buildBillingEvent(
	step: BillingStep,
	email: string,
	atSeconds: number,
): Promise<MetaBillingEvent> {
	const [eventId, emailHash] = await Promise.all([
		sha256Hex(
			step.name === "StartTrial"
				? `start_trial:${step.subscriptionId}`
				: `subscribe:${step.userId}`,
		),
		sha256Hex(email.trim().toLowerCase()),
	]);
	return {
		event_name: step.name,
		event_time: atSeconds,
		event_id: eventId,
		action_source: "system_generated",
		user_data: { em: [emailHash] },
		...(step.name === "Subscribe"
			? { custom_data: { value: step.value, currency: "USD" } }
			: {}),
	};
}

interface MetaServerEvent {
	event_name: string;
	event_time: number;
	event_id: string;
	action_source: "website";
	event_source_url: string;
	user_data: Record<string, string | string[]>;
	custom_data: { status: boolean; content_name: string };
}

/**
 * The server copy of the sign-up event. The email (trimmed and lowercased, as
 * Meta asks) and the account id go hashed; the IP address, the user agent and
 * Meta's cookies go as they are, which is how Meta takes them. No IP is sent
 * when none is known.
 */
export async function buildRegistrationEvent(input: {
	userId: string;
	email: string;
	userAgent: string;
	clientIp: string | null;
	fbp: string | null;
	fbc: string | null;
	eventSourceUrl: string;
	nowMs: number;
}): Promise<MetaServerEvent> {
	const [eventId, emailHash, accountHash] = await Promise.all([
		registrationEventId(input.userId),
		sha256Hex(input.email.trim().toLowerCase()),
		sha256Hex(input.userId),
	]);
	return {
		event_name: REGISTRATION_EVENT_NAME,
		event_time: Math.floor(input.nowMs / 1000),
		event_id: eventId,
		action_source: "website",
		event_source_url: input.eventSourceUrl,
		user_data: {
			em: [emailHash],
			external_id: [accountHash],
			client_user_agent: input.userAgent,
			...(input.clientIp ? { client_ip_address: input.clientIp } : {}),
			...(input.fbp ? { fbp: input.fbp } : {}),
			...(input.fbc ? { fbc: input.fbc } : {}),
		},
		custom_data: { ...REGISTRATION_CUSTOM_DATA },
	};
}

/**
 * The Graph API request that sends `event`: the URL, and the form fields to
 * POST. The access token is a form field, never part of the URL: the URL
 * lands in logs and in the edge Sentry client's breadcrumbs, which nothing
 * scrubs there.
 */
export function metaEventsRequest(
	event: MetaServerEvent | MetaBillingEvent,
	config: { pixelId: string; accessToken: string; testEventCode: string | null },
): { url: string; fields: Array<[string, string]> } {
	if (!/^\d+$/.test(config.pixelId)) {
		throw new Error("META_PIXEL_ID is not a numeric dataset id");
	}
	const fields: Array<[string, string]> = [
		["data", JSON.stringify([event])],
		["access_token", config.accessToken],
	];
	if (config.testEventCode) {
		fields.push(["test_event_code", config.testEventCode]);
	}
	return {
		url: `https://graph.facebook.com/${META_GRAPH_VERSION}/${config.pixelId}/events`,
		fields,
	};
}

/**
 * What a failed Graph API reply may put in a log: its status, Meta's error
 * code and trace id. Never its message, which can quote what was sent.
 */
export function metaReplySummary(
	status: number,
	reply: unknown,
): {
	status: number;
	error_code: number | null;
	error_subcode: number | null;
	fbtrace_id: string | null;
} {
	const error = isRecord(reply) && isRecord(reply.error) ? reply.error : null;
	const trace = error?.fbtrace_id ?? (isRecord(reply) ? reply.fbtrace_id : null);
	return {
		status,
		error_code: typeof error?.code === "number" ? error.code : null,
		error_subcode:
			typeof error?.error_subcode === "number" ? error.error_subcode : null,
		fbtrace_id: typeof trace === "string" ? trace.slice(0, 64) : null,
	};
}

/** Whether a request carries the Global Privacy Control signal (`Sec-GPC: 1`). */
export function isGpcSignal(secGpc: string | null): boolean {
	return secGpc?.trim() === "1";
}
