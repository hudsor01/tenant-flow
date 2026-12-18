/**
 * Tenant notices (66.5 ROLL-03; D-19, D-20): the record of each late notice
 * email (late rent or unpaid balance, both of kind `late_rent`), and the call
 * that sends one.
 *
 * `tenant_notices` is written only by the send-tenant-notice Edge Function
 * (service role); owners SELECT their own rows. The late-notice dialog reads
 * the newest `sent` row for its lease and month to say when the notice was
 * emailed and to ask before a resend (D-20, UI-20).
 *
 * The send is an owner-authenticated fetch with the session Bearer, modelled
 * on `callLeaseSignatureEdgeFunction`. The function answers each refusal with
 * a fixed `code` (66.5-12); this maps them onto `TenantNoticeError` so the
 * dialog toasts its own copy per code. No error here carries the server's
 * text: every message is fixed client copy.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { DiagnosticError } from "#lib/diagnostic-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { asRow, requireString, stringOrNull } from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import { mutationKeys } from "../mutation-keys";
import { PaywallError, paywallReason } from "./report-keys";

/** The refusal codes send-tenant-notice answers with, plus the limiter's 429. */
const TENANT_NOTICE_REFUSAL_CODES = [
	"invalid_request",
	"lease_not_found",
	"not_found",
	"already_sent",
	"no_tenant_email",
	"email_suppressed",
	"invalid_document",
	"email_failed",
	"rate_limited",
] as const;

export type TenantNoticeRefusalCode =
	(typeof TENANT_NOTICE_REFUSAL_CODES)[number];

const SEND_FAILED_COPY = "We couldn't email the notice. Please try again.";

/**
 * A refused or failed send. `code` is the function's fixed code (null for
 * the generic 500 or anything unrecognised), `status` the HTTP status, and
 * `emailedAt` the earlier send a 409 `already_sent` names.
 */
export class TenantNoticeError extends Error {
	readonly code: TenantNoticeRefusalCode | null;
	readonly status: number;
	readonly emailedAt: string | null;
	constructor(
		code: TenantNoticeRefusalCode | null,
		status: number,
		emailedAt: string | null = null,
	) {
		super(SEND_FAILED_COPY);
		this.name = "TenantNoticeError";
		this.code = code;
		this.status = status;
		this.emailedAt = emailedAt;
	}
}

/** The newest emailed late notice for a lease and month. */
interface TenantNoticeRow {
	id: string;
	emailStatus: string;
	emailedAt: string | null;
	documentId: string | null;
	createdAt: string;
}

interface SendTenantNoticeInput {
	leaseId: string;
	documentId: string;
	/** The owner's current month, YYYY-MM-01. */
	periodMonth: string;
	/** Dollars, the notice's Total owed (fills the email sentence). */
	totalOwed: number;
	/**
	 * The notice's `rentIsLate`: names the email's subject, title and
	 * attachment late rent, else an unpaid balance, as the PDF's heading reads.
	 */
	rentIsLate: boolean;
	/** True only after the owner confirmed a second email for the month. */
	resend: boolean;
}

interface SendTenantNoticeResult {
	noticeId: string;
	emailedAt: string;
}

const TENANT_NOTICE_SELECT =
	"id, email_status, emailed_at, document_id, created_at" as const;

function mapTenantNoticeRow(raw: unknown): TenantNoticeRow {
	const mapper = "mapTenantNoticeRow";
	const row = asRow(mapper, raw);
	return {
		id: requireString(mapper, row, "id"),
		emailStatus: requireString(mapper, row, "email_status"),
		emailedAt: stringOrNull(row, "emailed_at"),
		documentId: stringOrNull(row, "document_id"),
		createdAt: requireString(mapper, row, "created_at"),
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function refusalCode(raw: unknown): TenantNoticeRefusalCode | null {
	return TENANT_NOTICE_REFUSAL_CODES.find((code) => code === raw) ?? null;
}

async function callSendTenantNotice(
	payload: SendTenantNoticeInput,
): Promise<SendTenantNoticeResult> {
	const supabase = createClient();
	const { data: sessionData } = await supabase.auth.getSession();
	const token = sessionData.session?.access_token;
	if (!token) throw new Error("Not authenticated");

	const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const response = await fetch(`${baseUrl}/functions/v1/send-tenant-notice`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(payload),
	});
	const body: unknown = await response.json().catch(() => null);
	const fields = isRecord(body) ? body : {};

	if (!response.ok) {
		// The tier gate's 402 (D-19, UI-22): the paywall toast, never a plan
		// check on the client.
		if (response.status === 402) {
			throw new PaywallError(
				SEND_FAILED_COPY,
				typeof fields.upgrade_url === "string"
					? fields.upgrade_url
					: "/billing/plans?source=tenant_notice_gate",
				"tenant_notice",
				paywallReason(fields.reason),
			);
		}
		if (response.status === 429) {
			throw new TenantNoticeError("rate_limited", 429);
		}
		const code = refusalCode(fields.code);
		const emailedAt =
			code === "already_sent" && typeof fields.emailedAt === "string"
				? fields.emailedAt
				: null;
		throw new TenantNoticeError(code, response.status, emailedAt);
	}

	if (
		typeof fields.noticeId !== "string" ||
		typeof fields.emailedAt !== "string"
	) {
		throw new DiagnosticError(
			"send-tenant-notice: the success body has no noticeId or emailedAt",
		);
	}
	return { noticeId: fields.noticeId, emailedAt: fields.emailedAt };
}

export const tenantNoticeKeys = {
	all: ["tenant-notices"] as const,
	/** Invalidation target after a send for this lease. */
	forLease: (leaseId: string) => [...tenantNoticeKeys.all, leaseId] as const,
	latest: (leaseId: string, periodMonth: string) =>
		[...tenantNoticeKeys.forLease(leaseId), "latest", periodMonth] as const,
};

export const tenantNoticeQueries = {
	/**
	 * The newest `sent` late_rent notice for the lease and month
	 * (`periodMonth` = YYYY-MM-01), or null when none was emailed.
	 */
	latest: (leaseId: string, periodMonth: string) =>
		queryOptions({
			queryKey: tenantNoticeKeys.latest(leaseId, periodMonth),
			queryFn: async (): Promise<TenantNoticeRow | null> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("tenant_notices")
					.select(TENANT_NOTICE_SELECT)
					.eq("lease_id", leaseId)
					.eq("kind", "late_rent")
					.eq("period_month", periodMonth)
					.eq("email_status", "sent")
					.order("emailed_at", { ascending: false })
					.limit(1);
				if (error) handlePostgrestError(error, "tenant notices");
				const row = data?.[0];
				return row ? mapTenantNoticeRow(row) : null;
			},
			enabled: uuidSchema.safeParse(leaseId).success,
			...QUERY_CACHE_TIMES.DETAIL,
		}),
};

export const tenantNoticeMutations = {
	send: () =>
		mutationOptions({
			mutationKey: mutationKeys.tenantNotices.send,
			mutationFn: callSendTenantNotice,
		}),
};
