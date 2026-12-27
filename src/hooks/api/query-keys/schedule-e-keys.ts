/**
 * The Schedule E report's figures: each property's rent received in a tax
 * year, from the rent ledger, and its expenses by category.
 */
import { queryOptions } from "@tanstack/react-query";
import { DiagnosticError } from "#lib/diagnostic-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type { ScheduleEProperty, ScheduleESummary } from "#types/reports";
import { isExpenseCategory } from "../../../../supabase/functions/_shared/expense-categories";
import {
	POSTGREST_MAX_ROWS,
	readAllPages,
} from "../../../../supabase/functions/_shared/read-all-pages";
import { taxYearEnd } from "../../../../supabase/functions/_shared/tax-year-reports";
import {
	fetchEveryPropertyPerformanceRow,
	mapPropertyPerformance,
	taxYearRange,
} from "./property-performance-mappers";
import { reportKeys } from "./report-keys";

const CONTEXT = "Schedule E report";

/** Every property the owner has or had: its status and address. */
function fetchProperties(ownerId: string) {
	const supabase = createClient();
	return readAllPages(async (afterId) => {
		let q = supabase
			.from("properties")
			.select(
				"id, status, address_line1, address_line2, city, state, postal_code",
			)
			.eq("owner_user_id", ownerId);
		if (afterId !== null) q = q.gt("id", afterId);
		const { data, error } = await q.order("id").limit(POSTGREST_MAX_ROWS);
		if (error) handlePostgrestError(error, CONTEXT);
		return data ?? [];
	});
}

/** The year's expenses, soft-deleted ones left out. */
function fetchExpenses(ownerId: string, from: string, to: string) {
	const supabase = createClient();
	return readAllPages(async (afterId) => {
		let q = supabase
			.from("expenses")
			.select("id, property_id, category, amount")
			.eq("owner_user_id", ownerId)
			.neq("status", "inactive")
			.gte("expense_date", from)
			.lte("expense_date", to);
		if (afterId !== null) q = q.gt("id", afterId);
		const { data, error } = await q.order("id").limit(POSTGREST_MAX_ROWS);
		if (error) handlePostgrestError(error, CONTEXT);
		return data ?? [];
	});
}

export const scheduleEQueries = {
	/** Null when the server cannot report the year's rent received yet. */
	summary: (year: number, today: string) =>
		queryOptions({
			queryKey: reportKeys.scheduleE(year, today),
			queryFn: async (): Promise<ScheduleESummary | null> => {
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				const from = `${year}-01-01`;
				const to = taxYearEnd(year, today);
				const [performance, properties, expenses] = await Promise.all([
					fetchEveryPropertyPerformanceRow({
						p_user_id: user.id,
						p_timeframe: taxYearRange(year, today),
						p_today: today,
					}),
					fetchProperties(user.id),
					fetchExpenses(user.id, from, to),
				]);
				if (performance.error) handlePostgrestError(performance.error, CONTEXT);
				const rent = mapPropertyPerformance(
					performance.data,
					{ start_date: from, end_date: to },
					new Set(
						properties
							.filter((property) => property.status === "inactive")
							.map((property) => property.id),
					),
				);
				if (rent.status !== "ready") return null;

				const addresses = new Map(
					properties.map((property) => [
						property.id,
						[
							property.address_line1,
							property.address_line2,
							property.city,
							`${property.state} ${property.postal_code}`,
						]
							.filter(Boolean)
							.join(", "),
					]),
				);
				const columns = new Map(
					rent.properties.map((property): [string, ScheduleEProperty] => [
						property.propertyId,
						{
							id: property.propertyId,
							name: property.propertyName,
							address: addresses.get(property.propertyId) ?? "",
							rentReceived: property.rentReceived,
							expenses: {},
						},
					]),
				);
				for (const { property_id, category, amount } of expenses) {
					const column = columns.get(property_id);
					// Added between the two reads. A tax report must never drop an
					// amount quietly, so the read fails and "Try Again" re-reads it.
					if (!column) {
						throw new DiagnosticError(
							"Schedule E: an expense's property is not in the year's list",
						);
					}
					const key = isExpenseCategory(category) ? category : "other";
					column.expenses[key] =
						Math.round(((column.expenses[key] ?? 0) + amount) * 100) / 100;
				}
				return {
					year,
					properties: [...columns.values()].filter(
						(property) =>
							property.rentReceived !== 0 ||
							Object.keys(property.expenses).length > 0,
					),
				};
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),
};
