/**
 * Owner feedback (pre-campaign fix list P0-5): the call that sends one
 * submission, and the admin's paged read of all of them.
 *
 * `owner_feedback` is written only by the send-feedback Edge Function
 * (service role) and read only through `get_admin_owner_feedback`, which
 * raises unless the caller is an admin. The send is an owner-authenticated
 * fetch with the session Bearer, modelled on `callLeaseSignatureEdgeFunction`;
 * no error here carries the server's text.
 *
 * The admin read calls PostgREST directly, not through `supabase.rpc`: the
 * function is newer than the generated `src/types/supabase.ts`, which only a
 * production regeneration can change (as `signup-attribution-claim.tsx` calls
 * `claim_signup_attribution`). Once `bun run db:types` has run against a
 * database that has the function, `fetchOwnerFeedbackPage` can become
 * `supabase.rpc("get_admin_owner_feedback", { p_limit, p_offset })` followed
 * by `if (error) handlePostgrestError(error, "admin feedback")`; the mapper
 * stays as it is.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { DiagnosticError } from "#lib/diagnostic-error";
import {
	asRow,
	nullableNumber,
	nullableString,
	requireNumber,
	requireString,
} from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import type { FeedbackSubmission } from "#lib/validation/feedback";
import { mutationKeys } from "../mutation-keys";

const FEEDBACK_SEND_FAILED_COPY =
	"We couldn't send your feedback. Please try again.";
const FEEDBACK_RATE_LIMITED_COPY =
	"You've sent feedback several times in the last hour. Please try again later.";

/** Rows per page of the admin list; the function allows up to 200. */
export const OWNER_FEEDBACK_PAGE_SIZE = 25;

/** One feedback submission with the account it came from. */
export interface OwnerFeedbackRow {
	id: string;
	ownerUserId: string;
	liked: string | null;
	disliked: string | null;
	wanted: string | null;
	/** 1 to 5, or null when the owner gave none. */
	rating: number | null;
	createdAt: string;
	ownerEmail: string;
	ownerFullName: string | null;
	subscriptionStatus: string | null;
	subscriptionPlan: string | null;
	trialEndsAt: string | null;
	signedUpAt: string | null;
	/** The first campaign touch saved with the account, when it had one. */
	firstUtmCampaign: string | null;
	/** The ad set, as the campaign's links tag it. */
	firstUtmTerm: string | null;
	/** The ad, as the campaign's links tag it. */
	firstUtmContent: string | null;
	firstUtmSource: string | null;
}

interface OwnerFeedbackPage {
	rows: OwnerFeedbackRow[];
	/** Every feedback row there is, from the function's `total_count`. */
	total: number;
}

/** One `get_admin_owner_feedback` row, and the total it carries. */
function mapOwnerFeedbackRow(raw: unknown): {
	row: OwnerFeedbackRow;
	total: number;
} {
	const mapper = "mapOwnerFeedbackRow";
	const row = asRow(mapper, raw);
	return {
		row: {
			id: requireString(mapper, row, "id"),
			ownerUserId: requireString(mapper, row, "owner_user_id"),
			liked: nullableString(mapper, row, "liked"),
			disliked: nullableString(mapper, row, "disliked"),
			wanted: nullableString(mapper, row, "wanted"),
			rating: nullableNumber(mapper, row, "rating"),
			createdAt: requireString(mapper, row, "created_at"),
			ownerEmail: requireString(mapper, row, "owner_email"),
			ownerFullName: nullableString(mapper, row, "owner_full_name"),
			subscriptionStatus: nullableString(mapper, row, "subscription_status"),
			subscriptionPlan: nullableString(mapper, row, "subscription_plan"),
			trialEndsAt: nullableString(mapper, row, "trial_ends_at"),
			signedUpAt: nullableString(mapper, row, "signed_up_at"),
			firstUtmCampaign: nullableString(mapper, row, "first_utm_campaign"),
			firstUtmTerm: nullableString(mapper, row, "first_utm_term"),
			firstUtmContent: nullableString(mapper, row, "first_utm_content"),
			firstUtmSource: nullableString(mapper, row, "first_utm_source"),
		},
		total: requireNumber(mapper, row, "total_count"),
	};
}

/** The session's access token. Only the Bearer token is read from the session. */
async function sessionAccessToken(): Promise<string> {
	const { data } = await createClient().auth.getSession();
	const token = data.session?.access_token;
	if (!token) throw new Error("Not authenticated");
	return token;
}

async function callSendFeedback(payload: FeedbackSubmission): Promise<void> {
	const token = await sessionAccessToken();
	const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const response = await fetch(`${baseUrl}/functions/v1/send-feedback`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(payload),
	});
	if (response.ok) return;
	// Fixed client copy only: the function's body is never shown.
	if (response.status === 429) throw new Error(FEEDBACK_RATE_LIMITED_COPY);
	throw new Error(FEEDBACK_SEND_FAILED_COPY);
}

async function fetchOwnerFeedbackPage(
	page: number,
): Promise<OwnerFeedbackPage> {
	const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
	if (!supabaseUrl || !publishableKey) {
		throw new DiagnosticError(
			"get_admin_owner_feedback: the Supabase URL or key is not configured",
		);
	}
	const token = await sessionAccessToken();
	const response = await fetch(
		`${supabaseUrl}/rest/v1/rpc/get_admin_owner_feedback`,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				apikey: publishableKey,
				Authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({
				p_limit: OWNER_FEEDBACK_PAGE_SIZE,
				p_offset: page * OWNER_FEEDBACK_PAGE_SIZE,
			}),
		},
	);
	if (!response.ok) {
		throw new DiagnosticError(
			`get_admin_owner_feedback: PostgREST answered ${response.status}`,
		);
	}
	const body: unknown = await response.json();
	if (!Array.isArray(body)) {
		throw new DiagnosticError(
			"get_admin_owner_feedback: expected an array of rows",
		);
	}
	const mapped = body.map(mapOwnerFeedbackRow);
	return {
		rows: mapped.map((entry) => entry.row),
		// Every row carries the same total; a page past the end has no row.
		total: mapped[0]?.total ?? 0,
	};
}

export const adminFeedbackKeys = {
	all: ["admin-feedback"] as const,
	page: (page: number) => [...adminFeedbackKeys.all, "list", page] as const,
};

export const adminFeedbackQueries = {
	/** One page of all feedback, newest first. `page` counts from 0. */
	page: (page: number) =>
		queryOptions({
			queryKey: adminFeedbackKeys.page(page),
			queryFn: () => fetchOwnerFeedbackPage(page),
			// An admin opening the page wants what was sent a minute ago.
			staleTime: 30 * 1000,
		}),
};

export const feedbackMutations = {
	send: () =>
		mutationOptions({
			mutationKey: mutationKeys.feedback.send,
			mutationFn: (payload: FeedbackSubmission) => callSendFeedback(payload),
		}),
};
