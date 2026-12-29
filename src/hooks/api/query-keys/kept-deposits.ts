/**
 * Deposit money kept in a tax year, for the year-end report and the tax
 * documents: the entries their exports read, through the same filters and the
 * same sum (`_shared/tax-year-reports.ts`), under RLS and owner-scoped.
 */

import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import {
	POSTGREST_MAX_ROWS,
	readAllPages,
} from "../../../../supabase/functions/_shared/read-all-pages";
import {
	KEPT_DEPOSIT_SELECT,
	keptDepositFilters,
	keptDepositTotal,
	taxYearEnd,
} from "../../../../supabase/functions/_shared/tax-year-reports";

export async function fetchDepositsKeptInYear(
	ownerId: string,
	year: number,
	today: string,
	errorContext: string,
): Promise<number> {
	const supabase = createClient();
	const rows = await readAllPages(async (afterId) => {
		let kept = supabase.from("deposit_entries").select(KEPT_DEPOSIT_SELECT);
		for (const [column, operator, value] of keptDepositFilters(ownerId, {
			afterId,
			limit: POSTGREST_MAX_ROWS,
			from: `${year}-01-01`,
			to: taxYearEnd(year, today),
		})) {
			kept = kept.filter(column, operator, value);
		}
		const { data, error } = await kept.order("id").limit(POSTGREST_MAX_ROWS);
		if (error) handlePostgrestError(error, errorContext);
		return data ?? [];
	});
	return keptDepositTotal(rows);
}
