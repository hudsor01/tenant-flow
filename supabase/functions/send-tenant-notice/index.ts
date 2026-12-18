// Supabase Edge Function: send-tenant-notice
//
// Emails a saved late notice PDF (late rent, or an unpaid balance) to the
// lease's primary tenant (ROLL-03, D-19, D-20, D-26, D-33, UI-SPEC S8). Generating, saving and downloading the notice
// are free and happen in the browser; the TenantFlow-sent email is the paid
// part, like every other TenantFlow email. The body's rentIsLate, the flag the
// browser titled the PDF by, names the email: "Late rent notice" when a rent
// line on the notice is late, "Unpaid balance notice" when none is, in the
// subject, the layout title and the attachment name.
//
// Owner-authenticated (verify_jwt=false): validateBearerAuth resolves the
// caller from the Bearer token, and the owner id comes only from that user,
// never from the body. The service-role client bypasses RLS, so every read is
// scoped here: the lease must be the caller's and not deleted, and the vault
// document must be the caller's, filed against that lease (entity
// lease/<leaseId>), a PDF of at most 2 MB stored inside lease/<leaseId>/. A
// lease miss is 404 lease_not_found and a document miss is 404 not_found; in
// each, another owner's row and a missing one look the same.
//
// Refusals, in order: 400 for a malformed body; 404 lease_not_found, then 404
// not_found for the document; 402 for a plan without the feature
// (checkTierEntitlement, feature tenant_notice); 422 no_tenant_email; 422
// email_suppressed (both suppression layers; a lookup error refuses with the
// generic 500); 409 already_sent when this lease and month were already
// emailed and the owner did not ask to resend; 422 invalid_document when the
// stored file is not a PDF of at most 2 MB; 429 past 20 send attempts per
// owner per day (the shared limiter fails closed). The limiter runs after
// every refusal, so a refused request never uses up a send; an attempt that
// passes it and then fails to send (the record, Resend) does.
//
// Each attempt is recorded in tenant_notices, kind 'late_rent' under either
// name (the already-sent check reads it): pending, then sent (emailed_at,
// resend_message_id) or failed. The email goes from TenantFlow's noreply
// address with Reply-To set to the owner, carries Resend Idempotency-Key
// tenant-notice-<notice id>, and has no button and no link to a TenantFlow
// page (the shared layout's support mailto aside, as UI-SPEC S8 allows).
// Clients see fixed codes or the generic error only; logs and Sentry carry
// ids only: a request whose URL carries the tenant's address or a stored file
// name logs a fixed Error when it fails, never its raw error, which can quote
// that URL.

import type { SupabaseClient } from "@supabase/supabase-js";
import { validateBearerAuth } from "../_shared/auth.ts";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
	emailNote,
	emailText,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import { validateEnv } from "../_shared/env.ts";
import {
	captureWebhookError,
	errorResponse,
	logEvent,
} from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { formatReportCell } from "../_shared/report-format.ts";
import { sendEmail, uint8ToBase64 } from "../_shared/resend.ts";
import { isInStorageFolder } from "../_shared/storage-path.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import {
	checkTierEntitlement,
	GROWTH_AND_MAX_PLANS,
} from "../_shared/tier-gate.ts";

/** Dependency seam so the Deno test can inject a fake SupabaseClient. */
export interface TenantNoticeDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
}

const MAX_PDF_BYTES = 2_097_152;
const DOCUMENT_BUCKET = "tenant-documents";

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])-01$/;
/** One address: no whitespace (so no CR/LF), no list or header punctuation. */
const SINGLE_EMAIL_RE = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]+/g;

type NoticeCode =
	| "invalid_request"
	| "lease_not_found"
	| "not_found"
	| "already_sent"
	| "no_tenant_email"
	| "email_suppressed"
	| "invalid_document"
	| "email_failed";

interface NoticeRequest {
	leaseId: string;
	documentId: string;
	periodMonth: string;
	totalOwed: number;
	/** A rent line on the notice is late; it names the email (see the header). */
	rentIsLate: boolean;
	resend: boolean;
}

interface NoticeLease {
	id: string;
	tenantId: string | null;
	tenantFirstName: string | null;
	tenantFullName: string | null;
	tenantEmail: string | null;
	unitNumber: string | null;
	propertyName: string | null;
	propertyAddress: string | null;
	ownerName: string | null;
	ownerEmail: string | null;
}

interface NoticeDocument {
	id: string;
	filePath: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A trimmed non-empty string, or null. */
function text(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed === "" ? null : trimmed;
}

/** A PostgREST embed is an object, or a one-element array for some relations. */
function embedded(value: unknown): Record<string, unknown> | null {
	const first = Array.isArray(value) ? value[0] : value;
	return isRecord(first) ? first : null;
}

function codeResponse(
	req: Request,
	status: number,
	code: NoticeCode,
	extra: Record<string, string> = {},
): Response {
	return new Response(
		JSON.stringify({ error: "An error occurred", code, ...extra }),
		{ status, headers: getJsonHeaders(req) },
	);
}

/** True for a finite dollar amount, at least 0, below 100,000,000, with at most two decimals. */
function isMoney(value: unknown): value is number {
	if (typeof value !== "number" || !Number.isFinite(value)) return false;
	if (value < 0 || value >= 100_000_000) return false;
	const cents = value * 100;
	return Math.abs(cents - Math.round(cents)) < 1e-6;
}

/** The validated body, or null. Ids come back lower-case, as Postgres prints a uuid. */
function parseNoticeRequest(body: unknown): NoticeRequest | null {
	if (!isRecord(body)) return null;
	const { leaseId, documentId, periodMonth, totalOwed, rentIsLate, resend } = body;
	if (typeof leaseId !== "string" || !UUID_RE.test(leaseId)) return null;
	if (typeof documentId !== "string" || !UUID_RE.test(documentId)) return null;
	if (typeof periodMonth !== "string" || !PERIOD_MONTH_RE.test(periodMonth)) {
		return null;
	}
	if (!isMoney(totalOwed)) return null;
	if (typeof rentIsLate !== "boolean") return null;
	if (resend !== undefined && typeof resend !== "boolean") return null;
	return {
		leaseId: leaseId.toLowerCase(),
		documentId: documentId.toLowerCase(),
		periodMonth,
		totalOwed,
		rentIsLate,
		resend: resend === true,
	};
}

/**
 * The caller's lease with its tenant, unit, property and owner, or null when
 * the lease does not exist, is deleted, or belongs to another owner. The owner
 * id is compared after the read so a foreign lease and a missing one look the
 * same.
 */
async function loadOwnedLease(
	supabase: SupabaseClient,
	leaseId: string,
	userId: string,
): Promise<NoticeLease | null> {
	const { data, error } = await supabase
		.from("leases")
		.select(
			`id, owner_user_id, primary_tenant_id,
      tenants:primary_tenant_id ( first_name, last_name, name, email ),
      units:unit_id ( unit_number, properties:property_id ( name, address_line1, city, state ) )`,
		)
		.eq("id", leaseId)
		.neq("lease_status", "inactive")
		.maybeSingle();
	if (error) throw error;
	if (!isRecord(data) || data.owner_user_id !== userId) return null;

	const { data: owner, error: ownerError } = await supabase
		.from("users")
		.select("full_name, email")
		.eq("id", userId)
		.maybeSingle();
	if (ownerError) throw ownerError;
	const ownerRow = isRecord(owner) ? owner : null;

	const tenant = embedded(data.tenants);
	const unit = embedded(data.units);
	const property = unit ? embedded(unit.properties) : null;
	const firstName = text(tenant?.first_name);
	const lastName = text(tenant?.last_name);
	const joinedName = [firstName, lastName].filter(Boolean).join(" ");
	const address = [
		text(property?.address_line1),
		text(property?.city),
		text(property?.state),
	]
		.filter(Boolean)
		.join(", ");

	return {
		id: leaseId,
		tenantId: text(data.primary_tenant_id),
		tenantFirstName: firstName,
		tenantFullName: text(tenant?.name) ?? (joinedName === "" ? null : joinedName),
		tenantEmail: text(tenant?.email),
		unitNumber: typeof unit?.unit_number === "string" ? unit.unit_number : null,
		propertyName: text(property?.name),
		propertyAddress: address === "" ? null : address,
		ownerName: text(ownerRow?.full_name),
		ownerEmail: text(ownerRow?.email),
	};
}

/**
 * The vault document behind the notice: the caller's, filed against this
 * lease, a PDF of at most 2 MB, stored inside lease/<leaseId>/. Null on any
 * mismatch. The path check keeps the service-role download inside the lease's
 * own folder, whatever the row's file_path says.
 */
async function loadNoticeDocument(
	supabase: SupabaseClient,
	documentId: string,
	leaseId: string,
	userId: string,
): Promise<NoticeDocument | null> {
	const { data, error } = await supabase
		.from("documents")
		.select("id, file_path")
		.eq("id", documentId)
		.eq("owner_user_id", userId)
		.eq("entity_type", "lease")
		.eq("entity_id", leaseId)
		.eq("mime_type", "application/pdf")
		.lte("file_size", MAX_PDF_BYTES)
		.maybeSingle();
	if (error) throw error;
	if (!isRecord(data) || typeof data.file_path !== "string") return null;
	if (!isInStorageFolder(data.file_path, "lease", leaseId)) return null;
	return { id: documentId, filePath: data.file_path };
}

/**
 * The same rule as formatUnitName in src/lib/formatters/unit-label.ts (an Edge
 * Function cannot import src/): "Unit 4B" for a unit number, a name stands
 * bare, "Unnamed unit" when there is none. The Deno test pins it to the inputs
 * plan 11 checks unit_display_label against.
 */
export function formatUnitName(unitNumber: string | null | undefined): string {
	const unit = unitNumber?.trim();
	if (!unit) return "Unnamed unit";
	if (/^#?\d/.test(unit)) return `Unit ${unit}`;
	if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,5}$/.test(unit)) return unit;
	return /\d/.test(unit) || unit === unit.toUpperCase() ? `Unit ${unit}` : unit;
}

/** A name with control characters (CR, LF, tab and the rest) folded to spaces. */
function plainName(value: string): string {
	return value.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim();
}

/** "2026-03-01" -> "2026-03". */
function periodLabel(periodMonth: string): string {
	return periodMonth.slice(0, 7);
}

/** The tenant email (UI-SPEC S8). Every value is escaped on its way in. */
export function buildTenantNoticeEmail(params: {
	tenantName: string | null;
	ownerName: string;
	total: string;
	place: string;
	/** "Late rent notice" or "Unpaid balance notice": the layout's title. */
	title: string;
}): string {
	const greeting = params.tenantName ? `Hello ${params.tenantName},` : "Hello,";
	const summary = `${params.ownerName} sent you the attached notice about a balance of ${params.total} owed under your lease at ${params.place}.`;
	const body = [
		emailText(escapeHtml(greeting)),
		emailText(escapeHtml(summary)),
		emailText(
			escapeHtml(
				`If you have questions, reply to this email to reach ${params.ownerName} directly.`,
			),
		),
		emailText(
			escapeHtml(
				"This is a reminder of an unpaid balance under your lease. It is not a legal notice.",
			),
		),
		emailNote(
			escapeHtml(
				`Sent by TenantFlow on behalf of ${params.ownerName}. TenantFlow does not process payments.`,
			),
		),
	].join("\n");
	return wrapEmailLayout(body, {
		preheader: summary,
		title: params.title,
	});
}

const STAMP_ATTEMPTS = 3;

/**
 * Record the attempt's outcome. A failed write is tried again, up to
 * STAMP_ATTEMPTS in all, then captured, never thrown: a 'sent' stamp that
 * never lands leaves the row 'pending', which neither the 409 guard nor the
 * dialog's "emailed on" line reads, so the owner could email the tenant again.
 */
async function stampNotice(
	supabase: SupabaseClient,
	noticeId: string,
	payload: Record<string, string>,
): Promise<void> {
	let lastError: { message: string } | null = null;
	for (let attempt = 1; attempt <= STAMP_ATTEMPTS; attempt += 1) {
		const { error } = await supabase
			.from("tenant_notices")
			.update(payload)
			.eq("id", noticeId);
		if (!error) return;
		lastError = error;
		if (attempt < STAMP_ATTEMPTS) {
			await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
		}
	}
	captureWebhookError(new Error(lastError?.message ?? "stamp failed"), {
		action: "tenant_notice_stamp",
		notice_id: noticeId,
		email_status: payload.email_status,
		attempts: STAMP_ATTEMPTS,
	});
}

/** Core request handler. Exported so the Deno test can drive it with a fake
 *  Request and an injected client, without binding a listener. */
export async function handleRequest(
	req: Request,
	deps: TenantNoticeDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"NEXT_PUBLIC_APP_URL",
				"RESEND_API_KEY",
			],
		});
		const makeClient = deps.createClient ?? createAdminClient;
		const supabase = makeClient(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		// 1. The caller, from the Bearer token only.
		const auth = await validateBearerAuth(req, supabase);
		if ("error" in auth) {
			return new Response(JSON.stringify({ error: auth.error }), {
				status: auth.status,
				headers: getJsonHeaders(req),
			});
		}
		const { user } = auth;

		// 2. The body. totalOwed only fills the email sentence and rentIsLate
		//    only names the email: the owner's browser wrote the PDF that
		//    carries the same figure and heading, so both are trusted at the
		//    owner's own level (an owner can only mislabel their own notice).
		const raw: unknown = await req.json().catch(() => null);
		const input = parseNoticeRequest(raw);
		if (!input) return codeResponse(req, 400, "invalid_request");

		// 3. Ownership of the lease (404 lease_not_found), then of the
		//    document filed against it (404 not_found).
		const lease = await loadOwnedLease(supabase, input.leaseId, user.id);
		if (!lease) return codeResponse(req, 404, "lease_not_found");
		const doc = await loadNoticeDocument(
			supabase,
			input.documentId,
			input.leaseId,
			user.id,
		);
		if (!doc) return codeResponse(req, 404, "not_found");

		// 4. The paid-email gate: Growth or Max, active or trialing.
		const entitlementBlock = await checkTierEntitlement(req, supabase, user.id, {
			feature: "tenant_notice",
			upgrade_source: "tenant_notice_gate",
			entitled_plans: GROWTH_AND_MAX_PLANS,
		});
		if (entitlementBlock) return entitlementBlock;

		// 5. A deliverable tenant address: one address, no CR/LF.
		const tenantEmail = lease.tenantEmail;
		if (!lease.tenantId || !tenantEmail || !SINGLE_EMAIL_RE.test(tenantEmail)) {
			return codeResponse(req, 422, "no_tenant_email");
		}
		const ownerEmail = lease.ownerEmail;
		if (!ownerEmail || !SINGLE_EMAIL_RE.test(ownerEmail)) {
			return errorResponse(req, 500, new Error("owner email unusable"), {
				action: "send-tenant-notice-owner-email",
				lease_id: lease.id,
			});
		}

		// 6. Both suppression layers on the tenant address (stored lower-case
		//    by resend-webhook). A lookup that fails refuses: nothing is sent.
		const lookupEmail = tenantEmail.toLowerCase();
		const { data: suppressed, error: suppressedError } = await supabase.rpc(
			"is_notification_suppressed",
			{ p_email: lookupEmail },
		);
		if (suppressedError) {
			return errorResponse(req, 500, suppressedError, {
				action: "send-tenant-notice-suppression",
				lease_id: lease.id,
			});
		}
		if (suppressed === true) {
			return codeResponse(req, 422, "email_suppressed");
		}
		const { data: bounced, error: bouncedError } = await supabase
			.from("email_suppressions")
			.select("email")
			.eq("email", lookupEmail)
			.maybeSingle();
		if (bouncedError) {
			// This GET's URL carries the tenant's address, and a failed
			// request's error can quote that URL: the log gets a fixed Error.
			return errorResponse(
				req,
				500,
				new Error(
					`email_suppressions lookup failed${bouncedError.code ? ` (${bouncedError.code})` : ""}`,
				),
				{
					action: "send-tenant-notice-email-suppressions",
					lease_id: lease.id,
				},
			);
		}
		if (bounced) return codeResponse(req, 422, "email_suppressed");

		// 7. Once per lease and month unless the owner asks again.
		const { data: prior, error: priorError } = await supabase
			.from("tenant_notices")
			.select("emailed_at")
			.eq("owner_user_id", user.id)
			.eq("lease_id", lease.id)
			.eq("kind", "late_rent")
			.eq("period_month", input.periodMonth)
			.eq("email_status", "sent")
			.order("emailed_at", { ascending: false })
			.limit(1);
		if (priorError) {
			return errorResponse(req, 500, priorError, {
				action: "send-tenant-notice-prior",
				lease_id: lease.id,
			});
		}
		const latest = Array.isArray(prior) ? prior[0] : null;
		if (isRecord(latest) && !input.resend) {
			return codeResponse(req, 409, "already_sent", {
				emailedAt: typeof latest.emailed_at === "string" ? latest.emailed_at : "",
			});
		}

		// 8. The saved PDF, read with the service role from the lease's folder
		//    (checked in loadNoticeDocument), then checked again as bytes. Before
		//    the limiter and the record, so a bad document costs no send.
		const { data: blob, error: downloadError } = await supabase.storage
			.from(DOCUMENT_BUCKET)
			.download(doc.filePath);
		if (downloadError || !blob) {
			// The download URL carries the stored file's name, which the owner
			// chose and which can hold a person's name, and a failed request's
			// error can quote that URL: the log gets a fixed Error.
			const failure = downloadError
				? `notice download failed${downloadError.status ? ` (${downloadError.status})` : ""}`
				: "notice download returned no data";
			return errorResponse(req, 500, new Error(failure), {
				action: "send-tenant-notice-download",
				lease_id: lease.id,
			});
		}
		const bytes = new Uint8Array(await blob.arrayBuffer());
		const magic = new TextDecoder().decode(bytes.subarray(0, 5));
		if (bytes.length === 0 || bytes.length > MAX_PDF_BYTES || magic !== "%PDF-") {
			return codeResponse(req, 422, "invalid_document");
		}

		// 9. 20 send attempts per owner per day, counted only for a request
		//    that passed every refusal above; the limiter denies on any error.
		//    An attempt whose send then fails (the record, Resend) still counts.
		const limited = await rateLimit(req, {
			maxRequests: 20,
			windowMs: 86_400_000,
			prefix: "tenant-notice-email",
			identifier: user.id,
		});
		if (limited) return limited;

		// 10. Record the attempt before anything leaves.
		const { data: notice, error: insertError } = await supabase
			.from("tenant_notices")
			.insert({
				owner_user_id: user.id,
				lease_id: lease.id,
				tenant_id: lease.tenantId,
				document_id: doc.id,
				kind: "late_rent",
				period_month: input.periodMonth,
				email_status: "pending",
			})
			.select("id")
			.single();
		if (insertError || !isRecord(notice) || typeof notice.id !== "string") {
			return errorResponse(
				req,
				500,
				insertError ?? new Error("tenant_notices insert returned no id"),
				{ action: "send-tenant-notice-record", lease_id: lease.id },
			);
		}
		const noticeId = notice.id;

		// 11. Send. The owner's name is folded to one line before it reaches the
		//     subject; Resend takes the headers as JSON fields, not raw text.
		//     rentIsLate names the subject, the layout title and the attachment.
		const noticeTitle = input.rentIsLate ? "Late rent notice" : "Unpaid balance notice";
		const fileBase = input.rentIsLate ? "late-rent-notice" : "unpaid-balance-notice";
		const ownerName = plainName(lease.ownerName ?? "") || ownerEmail;
		const tenantName = lease.tenantFirstName ?? lease.tenantFullName;
		const unitLabel = formatUnitName(lease.unitNumber);
		const placeName = lease.propertyAddress ?? lease.propertyName;
		const result = await sendEmail({
			to: [tenantEmail],
			replyTo: ownerEmail,
			subject: `${noticeTitle} from ${ownerName}`,
			html: buildTenantNoticeEmail({
				tenantName: tenantName ? plainName(tenantName) : null,
				ownerName,
				total: formatReportCell(input.totalOwed, "money"),
				place: placeName ? `${placeName}, ${unitLabel}` : unitLabel,
				title: noticeTitle,
			}),
			attachments: [
				{
					filename: `${fileBase}-${periodLabel(input.periodMonth)}.pdf`,
					content: uint8ToBase64(bytes),
				},
			],
			idempotencyKey: `tenant-notice-${noticeId}`,
			tags: [{ name: "type", value: "tenant_notice_late_rent" }],
		});

		if (!result.success) {
			await stampNotice(supabase, noticeId, { email_status: "failed" });
			captureWebhookError(new Error("tenant notice send failed"), {
				action: "send-tenant-notice-send",
				notice_id: noticeId,
				lease_id: lease.id,
			});
			return codeResponse(req, 502, "email_failed");
		}

		const emailedAt = new Date().toISOString();
		await stampNotice(supabase, noticeId, {
			email_status: "sent",
			emailed_at: emailedAt,
			resend_message_id: result.id,
		});
		logEvent("tenant notice sent", {
			notice_id: noticeId,
			lease_id: lease.id,
		});
		return new Response(
			JSON.stringify({ success: true, noticeId, emailedAt }),
			{ status: 200, headers: getJsonHeaders(req) },
		);
	} catch (err) {
		return errorResponse(req, 500, err, { action: "send-tenant-notice" });
	}
}

// The handler registers Deno.serve() as a module side effect, like every Edge
// Function here. The Deno test sets DENO_TEST_NO_SERVE=1 and drives
// handleRequest() directly; in production the variable is never set.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
