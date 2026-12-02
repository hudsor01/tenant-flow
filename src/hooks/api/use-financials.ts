import { useQuery } from "@tanstack/react-query";
import { useLocalToday } from "#hooks/use-local-today";
import { financialQueries } from "./query-keys/financial-keys";

/** The owner's year to date, ending on their local day (66.3.1). */
export function useExpenseSummary() {
	const today = useLocalToday();
	return useQuery(financialQueries.expenseSummary(today));
}

export function useIncomeStatement(params: {
	start_date: string;
	end_date: string;
}) {
	return useQuery(financialQueries.incomeStatement(params));
}

export function useCashFlow(params: { start_date: string; end_date: string }) {
	return useQuery(financialQueries.cashFlow(params));
}

export function useBalanceSheet(asOfDate: string) {
	return useQuery(financialQueries.balanceSheet(asOfDate));
}
