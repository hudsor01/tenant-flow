/**
 * The admin's campaign results page (phase 66.8, CAMP-02, CAMP-03): counts
 * from `get_admin_campaign_results`, where visits stopped from
 * `get_admin_campaign_steps` (CAMP-05, CAMP-06), and the ad spend
 * `import_ad_spend` saves. Each raises unless the caller is an admin.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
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
import { mutationKeys } from "../mutation-keys";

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
	/** What it cost, in dollars, for the days imported. */
	spend: number;
}

export interface SignupWeek extends SignupCounts {
	/** Its Monday, `YYYY-MM-DD`. */
	week: string;
	/** Sign-ups whose trial has ended or who paid. */
	trialOver: number;
}

/** What one ad cost on one day, in dollars. */
export interface AdSpendRow {
	/** `YYYY-MM-DD`. */
	day: string;
	campaign: string;
	adSet: string;
	ad: string;
	amount: number;
}

interface CampaignResults {
	rows: CampaignResultRow[];
	/** All rows there are; `rows` stops at 500. */
	rowCount: number;
	/** The last day with imported spend, `YYYY-MM-DD`; null before the first. */
	spendThrough: string | null;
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
				spend: requireNumber(MAPPER, row, "spend"),
			};
		}),
		rowCount: requireNumber(MAPPER, body, "row_count"),
		spendThrough: nullableString(MAPPER, body, "spend_through"),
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

/** How far one campaign's visits got in the sign-up form; each step includes the ones after it. */
export interface CampaignStepRow {
	/** Null for the visits no campaign link brought; "" for a link without a name. */
	campaign: string | null;
	/** Zero for those other visits: only arrivals by a campaign link are recorded. */
	visits: number;
	opened: number;
	email: number;
	password: number;
	sent: number;
	completed: number;
}

/** One reason the form was not finished, and how many visits met it. */
export interface CampaignStop {
	/** "refused" by the form itself, or "failed" after it was sent. */
	kind: string;
	reason: string;
	visits: number;
}

/** How one campaign's visits left the page its link opened. */
export interface CampaignLanding {
	campaign: string;
	path: string;
	visits: number;
	/** Those that opened another page of the site next. */
	movedOn: number;
	/** Half stayed longer; null when none said. */
	seconds: number | null;
	/** Percent of the page half saw more of; null when none said. */
	scrolled: number | null;
}

interface CampaignStepsData {
	steps: CampaignStepRow[];
	stops: CampaignStop[];
	landings: CampaignLanding[];
}

const STEPS_MAPPER = "mapCampaignSteps";

/** The `get_admin_campaign_steps` JSON object. */
function mapCampaignSteps(raw: unknown): CampaignStepsData {
	const body = asRow(STEPS_MAPPER, raw);
	const count = (row: PostgrestRow, key: string) =>
		requireNumber(STEPS_MAPPER, row, key);
	const median = (row: PostgrestRow, key: string) =>
		row[key] === null ? null : count(row, key);
	return {
		steps: jsonArray<unknown>(body.steps).map((entry) => {
			const row = asRow(STEPS_MAPPER, entry);
			return {
				campaign: nullableString(STEPS_MAPPER, row, "campaign"),
				visits: count(row, "visits"),
				opened: count(row, "opened"),
				email: count(row, "email"),
				password: count(row, "password"),
				sent: count(row, "sent"),
				completed: count(row, "completed"),
			};
		}),
		stops: jsonArray<unknown>(body.stops).map((entry) => {
			const row = asRow(STEPS_MAPPER, entry);
			return {
				kind: requireString(STEPS_MAPPER, row, "kind"),
				reason: requireString(STEPS_MAPPER, row, "reason"),
				visits: count(row, "visits"),
			};
		}),
		landings: jsonArray<unknown>(body.landings).map((entry) => {
			const row = asRow(STEPS_MAPPER, entry);
			return {
				campaign: requireString(STEPS_MAPPER, row, "campaign"),
				path: requireString(STEPS_MAPPER, row, "path"),
				visits: count(row, "visits"),
				movedOn: count(row, "moved_on"),
				seconds: median(row, "seconds"),
				scrolled: median(row, "scrolled"),
			};
		}),
	};
}

export const adminCampaignKeys = {
	all: ["admin-campaigns"] as const,
	results: (weeks: number) =>
		[...adminCampaignKeys.all, "results", { weeks }] as const,
	steps: (weeks: number) =>
		[...adminCampaignKeys.all, "steps", { weeks }] as const,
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
	/** Where the visits of the same weeks stopped. */
	steps: (weeks: number) =>
		queryOptions({
			queryKey: adminCampaignKeys.steps(weeks),
			queryFn: async () => {
				const { data, error } = await createClient().rpc(
					"get_admin_campaign_steps",
					{ p_weeks: weeks },
				);
				if (error) handlePostgrestError(error, "campaign steps");
				return mapCampaignSteps(data);
			},
			staleTime: 30 * 1000,
		}),
};

export const adminCampaignMutations = {
	/** Replaces the saved spend of every day from `from` to `to`. */
	importSpend: () =>
		mutationOptions({
			mutationKey: mutationKeys.adminCampaigns.importSpend,
			mutationFn: async (file: {
				from: string;
				to: string;
				rows: AdSpendRow[];
			}) => {
				const { error } = await createClient().rpc("import_ad_spend", {
					p_from: file.from,
					p_to: file.to,
					p_rows: file.rows.map((row) => ({
						day: row.day,
						campaign: row.campaign,
						ad_set: row.adSet,
						ad: row.ad,
						amount: row.amount,
					})),
				});
				if (error) handlePostgrestError(error, "ad spend");
			},
		}),
};
