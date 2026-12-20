/**
 * The Meta Conversions API sign-up event (pre-campaign fix list P0-1).
 *
 * ONE DEFINITION FOR BOTH SENDERS. The browser (`src/lib/analytics/meta-pixel.ts`)
 * reads the event name, its custom data, the account-age rule and the event id
 * from this file, and `meta-capi/index.ts` builds the server copy from the
 * same values. Meta keeps one of the two copies because both carry the same
 * event_name and event_id, and neither side can drift from the other.
 *
 * A DEPENDENCY-FREE LEAF, like `rate-limit-decision.ts`: no import, and no
 * runtime global but the ones Deno, Node and every browser share
 * (`crypto.subtle`, `TextEncoder`, `URL`). That is what lets Vitest run it
 * (`__tests__/meta-capi-event.test.ts`) and the Next bundle import it. Do not
 * add an import.
 *
 * THE REQUEST BODY IS UNTRUSTED: anyone can post it. Only an account id,
 * Meta's two cookies and the page address are read from it. An event id, an
 * email address or anything else in it is ignored: the event id is derived
 * here from the account, and the email comes from the account the admin API
 * returns.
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
	if (typeof createdAt !== "string") return false;
	const created = Date.parse(createdAt);
	if (Number.isNaN(created)) return false;
	return Math.abs(nowMs - created) <= REGISTRATION_MAX_AGE_MS;
}

/** Lowercase hex SHA-256 of `text`, UTF-8 encoded. */
async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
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

interface RegistrationReport {
	/** The account the browser says it just created; believed only as decideRegistration allows. */
	userId: string;
	fbp: string | null;
	fbc: string | null;
	eventSourceUrl: string;
}

/**
 * The browser's report, validated, or null when it is not one: the account id
 * must be a UUID and the page must be on the app's origin (`appUrl`).
 */
export function readRegistrationReport(
	body: unknown,
	appUrl: string,
): RegistrationReport | null {
	if (!isRecord(body)) return null;
	const userId = body.user_id;
	if (typeof userId !== "string" || !UUID.test(userId)) return null;
	const eventSourceUrl = pageAddress(body.event_source_url, appUrl);
	if (eventSourceUrl === null) return null;
	return {
		userId,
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
}

interface RegistrationFacts {
	/** The account id the body names. */
	reportedUserId: string;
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
				| "measurement_off"
				| "too_old"
				| "no_email"
				| "no_user_agent";
	  };

/**
 * Whether to send Meta the server copy of a sign-up, and the account's email
 * and the browser's user agent when it does.
 *
 * The account id comes from the body, the one place an Edge Function here
 * takes an identity from one (CLAUDE.md: "never identity from the body"),
 * because a new account has no session while email confirmation is on. So it
 * is believed only for the account the sign-up dialog has just created:
 * - without a Bearer token, the account must still be unconfirmed;
 * - a Bearer token must belong to that same account;
 * - either way the account must be new (`isRecentAccount`).
 * Whoever reports it, a sign-up is sent only when the browser that created
 * the account allowed ad measurement then (`adMeasurement`): Global Privacy
 * Control or a "no" under Your Privacy Choices in that browser keeps it from
 * Meta, and a request's own Sec-GPC header cannot speak for the account.
 * Meta requires the user agent for a website event, and the email is what it
 * matches on.
 */
export function decideRegistration(
	facts: RegistrationFacts,
): RegistrationDecision {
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
	if (!account.adMeasurement) return { send: false, reason: "measurement_off" };
	if (!isRecentAccount(account.createdAt, facts.nowMs)) {
		return { send: false, reason: "too_old" };
	}
	if (!account.email) return { send: false, reason: "no_email" };
	if (!facts.userAgent) return { send: false, reason: "no_user_agent" };
	return { send: true, email: account.email, userAgent: facts.userAgent };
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
	event: MetaServerEvent,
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
