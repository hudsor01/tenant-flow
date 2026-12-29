import type { YearEndSummary } from "#types/reports";

export interface ExpenseCategoryTotal {
	category: string;
	amount: number;
}

/**
 * Return expense categories sorted by amount descending WITHOUT mutating the
 * input. `year-end-report-section` renders the raw `useYearEndSummary` cache
 * array; an in-place `.sort()` during render mutated the shared TanStack Query
 * cache (COMP-13, a Rules-of-React violation, doubly unsafe under React
 * Compiler). Spreading first leaves the source array untouched.
 */
export function sortExpenseCategoriesDesc(
	categories: readonly ExpenseCategoryTotal[],
): ExpenseCategoryTotal[] {
	return [...categories].sort((a, b) => b.amount - a.amount);
}

/**
 * Why the year's downloads are off, or null while the year loads or once it
 * has figures to download. The year-end page computes it once and its
 * Download PDF and the section's Download CSV share it, so a year with nothing
 * recorded turns both off (QA 2026-11-28 L-09: the CSV stayed on and
 * downloaded all $0). Both keep their tab stops (aria-disabled, not disabled)
 * and say it through aria-describedby, as the statements' Export does (OD-12).
 */
export function yearEndUnavailableReason({
	year,
	yearEndData,
	ledgerUnavailable,
	isLoadingYearEnd,
}: {
	year: number;
	yearEndData: YearEndSummary | undefined;
	ledgerUnavailable: boolean;
	isLoadingYearEnd: boolean;
}): string | null {
	if (isLoadingYearEnd) return null;
	if (ledgerUnavailable) {
		return "The rent ledger totals the year-end report is built on aren't available yet.";
	}
	if (yearEndData === undefined) {
		return `The figures for ${year} aren't available.`;
	}
	const hasData =
		yearEndData.rentReceived !== 0 ||
		yearEndData.depositsKept !== 0 ||
		yearEndData.operatingExpenses > 0 ||
		yearEndData.byProperty.length > 0;
	if (!hasData) {
		return `No income or expenses recorded for ${year}.`;
	}
	return null;
}
