/**
 * The tenant communication log (phase 67, COMMS-01..03): what the owner logs
 * by hand, and the emails sent to the tenant from the app.
 *
 * Reads go to the `tenant_communication_history` view, which adds the late
 * notices emailed from a lease's ledger. Hand-logged entries are written and
 * deleted straight on `tenant_communications` under RLS; an email goes through
 * the send-tenant-email Edge Function, which records it. Nothing edits an
 * entry.
 *
 * The function answers each refusal with a fixed `code`, mapped onto
 * `TenantEmailError` so the dialog shows its own copy. No error here carries
 * the server's text.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import {
	asRow,
	nullableString,
	requireString,
	stringOrNull,
} from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { uuidSchema } from "#lib/validation/common";
import type { LOGGED_CHANNELS } from "#lib/validation/tenant-communications";
import { mutationKeys } from "../mutation-keys";
import { PaywallError, paywallReason } from "./report-keys";

/** Entries added per "Show more". */
export const HISTORY_PAGE_SIZE = 20;

type LoggedChannel = (typeof LOGGED_CHANNELS)[number];

const TENANT_EMAIL_REFUSAL_CODES = [
	"invalid_request",
	"not_found",
	"no_tenant_email",
	"email_suppressed",
	"already_sent",
	"email_failed",
	"rate_limited",
] as const;

type TenantEmailRefusalCode = (typeof TENANT_EMAIL_REFUSAL_CODES)[number];

const SEND_FAILED_COPY = "We couldn't send the email. Please try again.";

/** An answered refusal or failure; `code` is null for anything unrecognised. */
export class TenantEmailError extends Error {
	readonly code: TenantEmailRefusalCode | null;
	constructor(code: TenantEmailRefusalCode | null) {
		super(SEND_FAILED_COPY);
		this.name = "TenantEmailError";
		this.code = code;
	}
}

export interface TenantCommunication {
	id: string;
	/** A late notice row is read from the ledger's own send record. */
	source: "communication" | "late_notice";
	channel: string;
	occurredAt: string;
	subject: string | null;
	body: string | null;
	sentTo: string | null;
	/** Null for an entry the owner logged by hand. */
	emailStatus: string | null;
	/** The month a late notice was for, YYYY-MM-01. */
	periodMonth: string | null;
}

interface TenantCommunicationPage {
	entries: TenantCommunication[];
	total: number;
}

interface LogCommunicationInput {
	tenantId: string;
	channel: LoggedChannel;
	/** ISO timestamp. */
	occurredAt: string;
	body: string;
}

interface SendTenantEmailInput {
	/** Made once per message, so a repeated request is never sent twice. */
	messageId: string;
	tenantId: string;
	subject: string;
	message: string;
}

const HISTORY_SELECT =
	"id, source, channel, occurred_at, subject, body, sent_to, email_status, period_month" as const;

function mapTenantCommunication(raw: unknown): TenantCommunication {
	const mapper = "mapTenantCommunication";
	const row = asRow(mapper, raw);
	return {
		id: requireString(mapper, row, "id"),
		source:
			requireString(mapper, row, "source") === "late_notice"
				? "late_notice"
				: "communication",
		channel: requireString(mapper, row, "channel"),
		occurredAt: requireString(mapper, row, "occurred_at"),
		subject: nullableString(mapper, row, "subject"),
		body: nullableString(mapper, row, "body"),
		sentTo: nullableString(mapper, row, "sent_to"),
		emailStatus: nullableString(mapper, row, "email_status"),
		periodMonth: nullableString(mapper, row, "period_month"),
	};
}

async function callSendTenantEmail(input: SendTenantEmailInput): Promise<void> {
	const supabase = createClient();
	const { data } = await supabase.auth.getSession();
	const token = data.session?.access_token;
	if (!token) throw new Error("Not authenticated");

	const response = await fetch(
		`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/send-tenant-email`,
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(input),
		},
	);
	if (response.ok) return;

	const body: unknown = await response.json().catch(() => null);
	const fields =
		typeof body === "object" && body !== null && !Array.isArray(body)
			? asRow("send-tenant-email", body)
			: {};
	if (response.status === 402) {
		throw new PaywallError(
			SEND_FAILED_COPY,
			stringOrNull(fields, "upgrade_url") ??
				"/billing/plans?source=tenant_notice_gate",
			"tenant_notice",
			paywallReason(fields.reason),
		);
	}
	if (response.status === 429) throw new TenantEmailError("rate_limited");
	throw new TenantEmailError(
		TENANT_EMAIL_REFUSAL_CODES.find((code) => code === fields.code) ?? null,
	);
}

export const tenantCommunicationKeys = {
	all: ["tenant-communications"] as const,
	history: (tenantId: string, limit: number) =>
		[...tenantCommunicationKeys.all, tenantId, limit] as const,
};

export const tenantCommunicationQueries = {
	/** The newest `limit` entries, newest first, with the full count. */
	history: (tenantId: string, limit: number) =>
		queryOptions({
			queryKey: tenantCommunicationKeys.history(tenantId, limit),
			queryFn: async (): Promise<TenantCommunicationPage> => {
				const supabase = createClient();
				const { data, error, count } = await supabase
					.from("tenant_communication_history")
					.select(HISTORY_SELECT, { count: "exact" })
					.eq("tenant_id", tenantId)
					.order("occurred_at", { ascending: false })
					.order("id", { ascending: false })
					.range(0, limit - 1);
				if (error) handlePostgrestError(error, "tenant communications");
				return {
					entries: (data ?? []).map(mapTenantCommunication),
					total: count ?? 0,
				};
			},
			enabled: uuidSchema.safeParse(tenantId).success,
			...QUERY_CACHE_TIMES.DETAIL,
		}),
};

export const tenantCommunicationMutations = {
	log: () =>
		mutationOptions({
			mutationKey: mutationKeys.tenantCommunications.log,
			mutationFn: async (input: LogCommunicationInput): Promise<void> => {
				const supabase = createClient();
				const user = await getCachedUser();
				const { error } = await supabase.from("tenant_communications").insert({
					owner_user_id: requireOwnerUserId(user?.id),
					tenant_id: input.tenantId,
					channel: input.channel,
					occurred_at: input.occurredAt,
					body: input.body,
				});
				if (error) handlePostgrestError(error, "tenant communications");
			},
		}),
	delete: () =>
		mutationOptions({
			mutationKey: mutationKeys.tenantCommunications.delete,
			mutationFn: async (id: string): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase
					.from("tenant_communications")
					.delete()
					.eq("id", id);
				if (error) handlePostgrestError(error, "tenant communications");
			},
		}),
	sendEmail: () =>
		mutationOptions({
			mutationKey: mutationKeys.tenantCommunications.sendEmail,
			mutationFn: callSendTenantEmail,
		}),
};
