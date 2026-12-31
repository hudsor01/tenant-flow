/**
 * Rent roll key factory, query leaf and types (ROLL-01, ROLL-04). The
 * boundary mapper lives in `rent-roll-mapper.ts` (300-line file size rule).
 *
 * ONE RPC (D-05): `get_rent_roll(p_month, p_today)` returns the whole month,
 * rows, per-property subtotals and totals, already summed in SQL. Nothing here
 * recomputes a total: the page and table render what SQL computed, so the roll
 * and its exports can never disagree with the database.
 *
 * MONEY BOUNDARY (D-02): every figure is DOLLARS, never scaled.
 *
 * NULL IS NOT ZERO (D-04, ROLL-04): an untracked lease's five figures, and any
 * subtotal or total with no tracked lease under it, are null and stay null;
 * the mapper rejects a roll that sends $0 in their place.
 */

import { queryOptions } from "@tanstack/react-query";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireString } from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { mapRentRoll } from "./rent-roll-mapper";

/** The five ledger figures, in dollars; null when no tracked lease sits under them. */
export interface RentRollFigures {
	charged: number | null;
	received: number | null;
	monthBalance: number | null;
	earlierBalance: number | null;
	totalOwed: number | null;
}

/** One lease on a unit for the month, or a Vacant unit. */
export interface RentRollRow extends RentRollFigures {
	kind: "lease" | "vacant";
	unitId: string;
	unitNumber: string | null;
	leaseId: string | null;
	leaseStatus: string | null;
	tenantName: string | null;
	rentAmount: number | null;
	tracked: boolean | null;
	hasMonthCharge: boolean | null;
	daysLate: number | null;
}

export interface RentRollSubtotal extends RentRollFigures {
	trackedLeases: number;
	untrackedLeases: number;
}

export interface RentRollProperty {
	propertyId: string;
	propertyName: string;
	addressLine1: string | null;
	unitCount: number;
	subtotal: RentRollSubtotal;
	rows: readonly RentRollRow[];
}

export interface RentRollTotals extends RentRollFigures {
	lateLeases: number;
	trackedLeases: number;
	untrackedLeases: number;
	vacantUnits: number;
	units: number;
	properties: number;
}

export interface RentRoll {
	/** The month's first day, `YYYY-MM-01`. */
	month: string;
	/** The owner's day the roll was computed for, `YYYY-MM-DD`. */
	today: string;
	/** The first month any lease is tracked from, `YYYY-MM-01`; null when none is. */
	earliestMonth: string | null;
	totals: RentRollTotals;
	properties: readonly RentRollProperty[];
}

/**
 * A month the roll can be asked for: `YYYY-MM`, a real month in 1900-2099.
 * Postgres has no year 0, and `parseLocalYmd` reads no year below 100, so a
 * looser pattern let `?month=0000-06` through to an RPC that always fails.
 */
export const RENT_ROLL_MONTH_PATTERN = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/;

export const rentRollKeys = {
	/** Invalidation target for every ledger and lease write that moves the roll. */
	all: ["rent-roll"] as const,
	/**
	 * One month (`YYYY-MM`) for the owner's day (`YYYY-MM-DD`): days late and
	 * the current month roll over with the day, so the day is part of the key.
	 */
	month: (month: string, today: string) =>
		[...rentRollKeys.all, "month", month, today] as const,
	/** The leases whose ledger starts after the owner's day (`YYYY-MM-DD`). */
	upcomingLedgers: (today: string) =>
		[...rentRollKeys.all, "upcoming-ledgers", today] as const,
};

/** A lease whose rent tracking has a start still to come. */
export interface UpcomingLedger {
	leaseId: string;
	/** `YYYY-MM-DD`. */
	startsOn: string;
}

export const rentRollQueries = {
	/** `today` is the owner's local day (useLocalToday), sent as `p_today`. */
	month: (month: string, today: string) =>
		queryOptions({
			queryKey: rentRollKeys.month(month, today),
			queryFn: async (): Promise<RentRoll> => {
				const supabase = createClient();
				const { data, error } = await supabase.rpc("get_rent_roll", {
					p_month: `${month}-01`,
					p_today: today,
				});
				if (error) handlePostgrestError(error, "rent roll");
				return mapRentRoll(data);
			},
			enabled: RENT_ROLL_MONTH_PATTERN.test(month),
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	/**
	 * The leases whose ledger has a start date still to come. The roll reads
	 * one that starts after its month as untracked, the same as a lease with no
	 * ledger at all, so the page says when it starts instead.
	 */
	upcomingLedgers: (today: string) =>
		queryOptions({
			queryKey: rentRollKeys.upcomingLedgers(today),
			queryFn: async (): Promise<UpcomingLedger[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("leases")
					.select("id, ledger_start_date")
					.neq("lease_status", "inactive")
					.gt("ledger_start_date", today)
					.order("id")
					.limit(1000);
				if (error) handlePostgrestError(error, "leases");
				return (data ?? []).map((row) => ({
					leaseId: requireString("upcomingLedgers", row, "id"),
					startsOn: requireString("upcomingLedgers", row, "ledger_start_date"),
				}));
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),
};
