/**
 * A tax-year report's sources for one owner, read through the service-role
 * client (export-report, generate-pdf). The admin client bypasses RLS, so
 * every read is scoped by the validated owner id here, once: the RPCs take it
 * as their owner argument, and the deleted-property ids and the kept deposit
 * entries filter on owner_user_id.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllPagesOrEnd } from "./read-all-pages.ts";
import {
	KEPT_DEPOSIT_SELECT,
	keptDepositFilters,
	loadTaxYearSources,
	type TaxYearLoad,
} from "./tax-year-reports.ts";

export function loadOwnerTaxYearSources(
	supabase: SupabaseClient,
	reportType: string,
	userId: string,
	year: number,
	today: string,
): Promise<TaxYearLoad> {
	return loadTaxYearSources(
		(name, args) => supabase.rpc(name, args),
		reportType,
		userId,
		year,
		today,
		(page) => {
			const owned = supabase
				.from("properties")
				.select("id")
				.eq("owner_user_id", userId)
				.eq("status", "inactive");
			const after =
				page.afterId === null ? owned : owned.gt("id", page.afterId);
			return after.order("id").limit(page.limit);
		},
		(page) => {
			let kept = supabase.from("deposit_entries").select(KEPT_DEPOSIT_SELECT);
			for (const [column, operator, value] of keptDepositFilters(userId, page)) {
				kept = kept.filter(column, operator, value);
			}
			return kept.order("id").limit(page.limit);
		},
		readAllPagesOrEnd,
	);
}
