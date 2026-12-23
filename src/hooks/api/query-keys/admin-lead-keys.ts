/**
 * The admin's sign-ups page (phase 66.8, CAMP-01): one page of accounts from
 * `get_admin_leads`, which raises unless the caller is an admin.
 */

import { queryOptions } from "@tanstack/react-query";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import {
	asRow,
	nullableString,
	type PostgrestRow,
	requireNumber,
	requireString,
} from "#lib/row-shape";
import { jsonArray } from "#lib/rpc-shape";
import { createClient } from "#lib/supabase/client";

/** Rows per page; the function allows up to 100. */
export const ADMIN_LEADS_PAGE_SIZE = 25;

/** The filter value for accounts that no campaign brought. */
export const NO_CAMPAIGN = "";

/** One tagged link, as the browser recorded it. */
export interface LeadTouch {
	source: string | null;
	campaign: string | null;
	/** `utm_term`, which the ads' links fill with the ad set. */
	adSet: string | null;
	/** `utm_content`, which the ads' links fill with the ad. */
	ad: string | null;
	at: string | null;
}

export interface AdminLead {
	userId: string;
	email: string;
	fullName: string | null;
	signedUpAt: string | null;
	emailConfirmedAt: string | null;
	subscriptionStatus: string | null;
	subscriptionPlan: string | null;
	trialEndsAt: string | null;
	firstTouch: LeadTouch;
	lastTouch: LeadTouch;
	firstPropertyAt: string | null;
	firstUnitAt: string | null;
	firstLeaseAt: string | null;
	rentTracking: boolean;
	/** Dollars without sales tax, before refunds, oldest first. */
	payments: Array<{ at: string; amount: number }>;
	/** Actions recorded while signed in, oldest first. */
	events: Array<{ at: string; name: string; path: string | null }>;
}

interface AdminLeadsPage {
	leads: AdminLead[];
	/** Sign-ups matching the filter. */
	total: number;
	/** Every first-touch campaign; `NO_CAMPAIGN` for the rest. */
	campaigns: Array<{ name: string; signups: number }>;
}

const MAPPER = "mapAdminLeadsPage";

function mapTouch(row: PostgrestRow, which: "first" | "last"): LeadTouch {
	return {
		source: nullableString(MAPPER, row, `${which}_utm_source`),
		campaign: nullableString(MAPPER, row, `${which}_utm_campaign`),
		adSet: nullableString(MAPPER, row, `${which}_utm_term`),
		ad: nullableString(MAPPER, row, `${which}_utm_content`),
		at: nullableString(MAPPER, row, `${which}_touch_at`),
	};
}

function mapLead(raw: unknown): AdminLead {
	const row = asRow(MAPPER, raw);
	return {
		userId: requireString(MAPPER, row, "user_id"),
		email: requireString(MAPPER, row, "email"),
		fullName: nullableString(MAPPER, row, "full_name"),
		signedUpAt: nullableString(MAPPER, row, "signed_up_at"),
		emailConfirmedAt: nullableString(MAPPER, row, "email_confirmed_at"),
		subscriptionStatus: nullableString(MAPPER, row, "subscription_status"),
		subscriptionPlan: nullableString(MAPPER, row, "subscription_plan"),
		trialEndsAt: nullableString(MAPPER, row, "trial_ends_at"),
		firstTouch: mapTouch(row, "first"),
		lastTouch: mapTouch(row, "last"),
		firstPropertyAt: nullableString(MAPPER, row, "first_property_at"),
		firstUnitAt: nullableString(MAPPER, row, "first_unit_at"),
		firstLeaseAt: nullableString(MAPPER, row, "first_lease_at"),
		rentTracking: row.rent_tracking === true,
		payments: jsonArray<unknown>(row.payments).map((entry) => {
			const payment = asRow(MAPPER, entry);
			return {
				at: requireString(MAPPER, payment, "at"),
				amount: requireNumber(MAPPER, payment, "amount"),
			};
		}),
		events: jsonArray<unknown>(row.events).map((entry) => {
			const event = asRow(MAPPER, entry);
			return {
				at: requireString(MAPPER, event, "at"),
				name: requireString(MAPPER, event, "name"),
				path: nullableString(MAPPER, event, "path"),
			};
		}),
	};
}

/** The `get_admin_leads` JSON object. */
function mapAdminLeadsPage(raw: unknown): AdminLeadsPage {
	const body = asRow(MAPPER, raw);
	return {
		leads: jsonArray<unknown>(body.leads).map(mapLead),
		total: requireNumber(MAPPER, body, "total"),
		campaigns: jsonArray<unknown>(body.campaigns).map((entry) => {
			const campaign = asRow(MAPPER, entry);
			return {
				name: requireString(MAPPER, campaign, "name"),
				signups: requireNumber(MAPPER, campaign, "signups"),
			};
		}),
	};
}

const adminLeadKeys = {
	all: ["admin-leads"] as const,
	page: (campaign: string | null, page: number) =>
		[...adminLeadKeys.all, "list", { campaign, page }] as const,
};

export const adminLeadQueries = {
	/** One page, newest first. `campaign` null is everyone; `page` counts from 0. */
	page: (campaign: string | null, page: number) =>
		queryOptions({
			queryKey: adminLeadKeys.page(campaign, page),
			queryFn: async () => {
				const { data, error } = await createClient().rpc("get_admin_leads", {
					...(campaign === null ? {} : { p_campaign: campaign }),
					p_limit: ADMIN_LEADS_PAGE_SIZE,
					p_offset: page * ADMIN_LEADS_PAGE_SIZE,
				});
				if (error) handlePostgrestError(error, "admin sign-ups");
				return mapAdminLeadsPage(data);
			},
			staleTime: 30 * 1000,
		}),
};
