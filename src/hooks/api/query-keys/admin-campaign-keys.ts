/**
 * The admin's campaign results page (phase 66.8, CAMP-02): counts from
 * `get_admin_campaign_results`, which raises unless the caller is an admin.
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

interface SignupCounts {
	signups: number;
	confirmed: number;
	activated: number;
	paid: number;
	/** Dollars without sales tax, before refunds. */
	revenue: number;
}

export interface CampaignResultRow extends SignupCounts {
	/** Null on the row for everything; "" for links and sign-ups without one. */
	campaign: string | null;
	/** Null on a campaign's total. */
	adSet: string | null;
	/** Null on an ad set's total. */
	ad: string | null;
	visits: number;
}

export interface SignupWeek extends SignupCounts {
	/** Its Monday, `YYYY-MM-DD`. */
	week: string;
	/** Sign-ups whose trial has ended or who paid. */
	trialOver: number;
}

interface CampaignResults {
	rows: CampaignResultRow[];
	/** All rows there are; `rows` stops at 500. */
	rowCount: number;
	/** Newest first, empty weeks included. */
	weeks: SignupWeek[];
}

const MAPPER = "mapCampaignResults";

function mapCounts(row: PostgrestRow): SignupCounts {
	return {
		signups: requireNumber(MAPPER, row, "signups"),
		confirmed: requireNumber(MAPPER, row, "confirmed"),
		activated: requireNumber(MAPPER, row, "activated"),
		paid: requireNumber(MAPPER, row, "paid"),
		revenue: requireNumber(MAPPER, row, "revenue"),
	};
}

/** The `get_admin_campaign_results` JSON object. */
function mapCampaignResults(raw: unknown): CampaignResults {
	const body = asRow(MAPPER, raw);
	return {
		rows: jsonArray<unknown>(body.rows).map((entry) => {
			const row = asRow(MAPPER, entry);
			return {
				...mapCounts(row),
				campaign: nullableString(MAPPER, row, "campaign"),
				adSet: nullableString(MAPPER, row, "ad_set"),
				ad: nullableString(MAPPER, row, "ad"),
				visits: requireNumber(MAPPER, row, "visits"),
			};
		}),
		rowCount: requireNumber(MAPPER, body, "row_count"),
		weeks: jsonArray<unknown>(body.cohorts).map((entry) => {
			const row = asRow(MAPPER, entry);
			return {
				...mapCounts(row),
				week: requireString(MAPPER, row, "week"),
				trialOver: requireNumber(MAPPER, row, "trial_over"),
			};
		}),
	};
}

const adminCampaignKeys = {
	all: ["admin-campaigns"] as const,
	results: (weeks: number) =>
		[...adminCampaignKeys.all, "results", { weeks }] as const,
};

export const adminCampaignQueries = {
	/** The last `weeks` weeks, this one included; the function allows 1 to 24. */
	results: (weeks: number) =>
		queryOptions({
			queryKey: adminCampaignKeys.results(weeks),
			queryFn: async () => {
				const { data, error } = await createClient().rpc(
					"get_admin_campaign_results",
					{ p_weeks: weeks },
				);
				if (error) handlePostgrestError(error, "campaign results");
				return mapCampaignResults(data);
			},
			staleTime: 30 * 1000,
		}),
};
