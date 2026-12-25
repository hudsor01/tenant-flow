/**
 * Financial Query Keys & Options
 * Query factories for the financial statements and the expense summary.
 *
 * The three statements are on one basis, the rent ledger, so they tie:
 * - get_billing_insights as of a date (end_date_param alone, 20261110123114)
 *   for every ledger figure: the balance sheet's as of its date, the income
 *   statement's and the cash flow's as of a period's end less as of the day
 *   before it (the rows dated in the period)
 * - get_deposit_totals as of the same dates for security deposits, which the
 *   rent ledger does not hold (66.6 DEP-04)
 * - get_expense_summary for expense data
 * Scheduled rent (get_dashboard_stats' revenue) is in none of them: it is not
 * money, and CLAUDE.md forbids summing it with the ledger's.
 *
 * The expense list and tax documents are in expense-keys.ts.
 */

import { queryOptions } from "@tanstack/react-query";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { jsonObjectOrEmpty } from "#lib/rpc-shape";
import { parseStatedWindow } from "#lib/stated-window";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type {
	ExpenseCategorySummary,
	ExpenseYearOverYear,
} from "#types/analytics";
import type {
	BalanceSheetData,
	BalanceSheetResult,
	CashFlowData,
	CashFlowResult,
	IncomeStatementData,
	IncomeStatementResult,
} from "#types/financial-statements";
import { taxYearEnd } from "../../../../supabase/functions/_shared/tax-year-reports";
import {
	mapExpenseMonthlyTotals,
	mapExpenseSummaryTotals,
} from "./expense-mappers";

export interface ExpenseSummaryData {
	categories: ExpenseCategorySummary[];
	monthly_totals: Array<{ month: string; amount: number }>;
	total_amount: number;
	monthly_average: number;
	yearOverYear: ExpenseYearOverYear;
}

/**
 * get_expense_summary's year over year (20261110123120): ready only beside
 * the prior period it states. The body before returns the change as the
 * literal null with no period, which is no figure.
 */
function mapExpenseYearOverYear(summary: unknown): ExpenseYearOverYear {
	const s = jsonObjectOrEmpty<Record<string, unknown>>(summary, {});
	const priorPeriod = parseStatedWindow(s["year_over_year_prior_period"]);
	const change = s["year_over_year_change"];
	if (priorPeriod === null) return { status: "unavailable" };
	return {
		status: "ready",
		change:
			typeof change === "number" && Number.isFinite(change) ? change : null,
		priorPeriod,
	};
}

const CACHE = { staleTime: 2 * 60 * 1000, gcTime: 10 * 60 * 1000 } as const;

/**
 * The rent ledger as of a date, as get_billing_insights reports it when given
 * only `end_date_param` (20261110123114). Dollars.
 */
interface LedgerPosition {
	/** collectedTotal: every receipt, net of reversals. */
	readonly collected: number;
	/** unpaidTotal: per-lease balances owed, floored at 0. */
	readonly receivable: number;
	/** creditBalanceTotal: per-lease receipts in excess of charges. */
	readonly creditBalances: number;
	/** chargedTotal: every charge, net of reversals and credits. */
	readonly charged: number;
	/** openingTotal: the opening balances among those charges. */
	readonly opening: number;
}

/**
 * Narrow a get_billing_insights payload to the balance sheet's figures. null
 * when any is missing: production's body before 20261110123114 returns none of
 * collectedTotal, creditBalanceTotal, chargedTotal or openingTotal (and a
 * literal 0 for unpaidTotal), and those must not reach the sheet as $0.
 */
function mapLedgerPosition(data: unknown): LedgerPosition | null {
	const raw = jsonObjectOrEmpty<Record<string, unknown>>(data, {});
	const {
		collectedTotal,
		unpaidTotal,
		creditBalanceTotal,
		chargedTotal,
		openingTotal,
	} = raw;
	if (
		typeof collectedTotal !== "number" ||
		typeof unpaidTotal !== "number" ||
		typeof creditBalanceTotal !== "number" ||
		typeof chargedTotal !== "number" ||
		typeof openingTotal !== "number"
	) {
		return null;
	}
	return {
		collected: collectedTotal,
		receivable: unpaidTotal,
		creditBalances: creditBalanceTotal,
		charged: chargedTotal,
		opening: openingTotal,
	};
}

/**
 * Security deposits as of a date (get_deposit_totals), each net of its
 * reversals. Dollars.
 */
interface DepositTotals {
	readonly received: number;
	/** Deductions other than rent owed: income on the day they are kept. */
	readonly kept: number;
	/** Deductions for rent owed. The ledger holds a receipt for each. */
	readonly appliedToRent: number;
	readonly returned: number;
	/** What is left of the money received: the owner owes it to tenants. */
	readonly held: number;
}

function mapDepositTotals(data: unknown): DepositTotals {
	const { received, kept, appliedToRent, returned } = jsonObjectOrEmpty<
		Record<string, unknown>
	>(data, {});
	if (
		typeof received !== "number" ||
		typeof kept !== "number" ||
		typeof appliedToRent !== "number" ||
		typeof returned !== "number"
	) {
		throw new DiagnosticError("get_deposit_totals returned no totals");
	}
	return {
		received,
		kept,
		appliedToRent,
		returned,
		held: received - kept - appliedToRent - returned,
	};
}

/**
 * What the rent ledger had charged as of a date, by type, for the income
 * statement: the four by-type keys get_billing_insights returns with
 * end_date_param alone (20261110123114), and openingTotal. With it they sum to
 * chargedTotal, the balance sheet's figure. Dollars.
 */
interface LedgerCharges {
	/** rentChargedTotal. */
	readonly rent: number;
	/** lateFeeChargedTotal. */
	readonly lateFees: number;
	/** manualChargedTotal. */
	readonly manual: number;
	/** creditTotal: zero or negative. */
	readonly credits: number;
}

/**
 * Narrow a get_billing_insights payload to the income statement's figures;
 * null when any is missing (the body before 20261110123114), so none of them
 * reaches the statement as $0.
 */
function mapLedgerCharges(data: unknown): LedgerCharges | null {
	const raw = jsonObjectOrEmpty<Record<string, unknown>>(data, {});
	const {
		rentChargedTotal,
		lateFeeChargedTotal,
		manualChargedTotal,
		creditTotal,
	} = raw;
	if (
		typeof rentChargedTotal !== "number" ||
		typeof lateFeeChargedTotal !== "number" ||
		typeof manualChargedTotal !== "number" ||
		typeof creditTotal !== "number"
	) {
		return null;
	}
	return {
		rent: rentChargedTotal,
		lateFees: lateFeeChargedTotal,
		manual: manualChargedTotal,
		credits: creditTotal,
	};
}

/**
 * The calendar day before a local YYYY-MM-DD date: the as-of date a period's
 * figures are differenced against, so the period counts its first day.
 */
function dayBefore(ymd: string): string {
	const date = parseLocalYmd(ymd);
	if (!date) throw new DiagnosticError(`Invalid statement date: ${ymd}`);
	date.setDate(date.getDate() - 1);
	return formatLocalYmd(date);
}

/** A statement period's `period` block. */
function statementPeriod(params: { start_date: string; end_date: string }) {
	return {
		start_date: params.start_date,
		end_date: params.end_date,
		label: `${params.start_date} to ${params.end_date}`,
	};
}

/**
 * Read the ledger as of a period's end and as of the day before it starts,
 * the deposits as of the same two days, and the period's expenses: the calls
 * the income statement and the cash flow make, the balance sheet's, over the
 * period. Errors surface.
 */
async function fetchLedgerPeriod(
	userId: string,
	params: { start_date: string; end_date: string },
	what: string,
	today: string,
) {
	const supabase = createClient();
	const beforeStart = dayBefore(params.start_date);
	const [
		endResult,
		beforeResult,
		expenseResult,
		depositsEndResult,
		depositsBeforeResult,
	] = await Promise.all([
		supabase.rpc("get_billing_insights", {
			owner_id_param: userId,
			end_date_param: params.end_date,
		}),
		supabase.rpc("get_billing_insights", {
			owner_id_param: userId,
			end_date_param: beforeStart,
		}),
		supabase.rpc("get_expense_summary", {
			p_user_id: userId,
			p_start_date: params.start_date,
			p_end_date: params.end_date,
			p_today: today,
		}),
		supabase.rpc("get_deposit_totals", { p_as_of: params.end_date }),
		supabase.rpc("get_deposit_totals", { p_as_of: beforeStart }),
	]);
	if (endResult.error) handlePostgrestError(endResult.error, `${what} ledger`);
	if (beforeResult.error)
		handlePostgrestError(beforeResult.error, `${what} ledger`);
	if (expenseResult.error)
		handlePostgrestError(expenseResult.error, `${what} expenses`);
	if (depositsEndResult.error)
		handlePostgrestError(depositsEndResult.error, `${what} deposits`);
	if (depositsBeforeResult.error)
		handlePostgrestError(depositsBeforeResult.error, `${what} deposits`);
	return {
		end: endResult.data,
		before: beforeResult.data,
		expenses: expenseResult.data,
		depositsEnd: mapDepositTotals(depositsEndResult.data),
		depositsBefore: mapDepositTotals(depositsBeforeResult.data),
	};
}

/** get_expense_summary's `total_amount` (dollars); any other shape throws. */
function mapExpenseTotal(data: unknown): number {
	const { total_amount: total } = jsonObjectOrEmpty<Record<string, unknown>>(
		data,
		{},
	);
	if (typeof total !== "number") {
		throw new DiagnosticError("get_expense_summary returned no total_amount");
	}
	return total;
}

/**
 * get_expense_summary's `p_start_date` defaults to January 1 of the owner's
 * year and has no "from the beginning" value of its own, so the sheet passes
 * Postgres's own unbounded date to count every expense before a date.
 */
const NO_LOWER_DATE_BOUND = "-infinity";

/** Dollars rounded to the cent, with -0 folded into 0 (it formats "-$0.00"). */
function toCents(amount: number): number {
	return Math.round(amount * 100) / 100 + 0;
}

/**
 * The balance sheet on a rent-ledger basis, as of `asOfDate`.
 *
 * Scheduled rent (get_dashboard_stats' revenue) appears nowhere: it is not
 * money, and CLAUDE.md forbids summing it with the ledger's. Every figure is
 * the ledger as of the end of `asOfDate`, or expenses dated on or before it:
 *
 *   Assets
 *     Cash = collectedTotal: money recorded as received (no expense is drawn
 *       from it: the data model records no account an expense was paid from),
 *       plus the deposit money kept for a reason other than rent owed. A
 *       deduction for rent owed is a receipt on the ledger already.
 *     Security Deposits Held = the deposit money received and not yet kept,
 *       applied to rent or returned, apart from Cash: it is the tenants'.
 *     Accounts Receivable = unpaidTotal: what tenants still owe, the Payment
 *       Summary's figure as of the date.
 *     No other asset line: nothing records a property's value or
 *       depreciation, so the sheet shows none rather than $0 lines.
 *   Liabilities
 *     Tenant Credit Balances = creditBalanceTotal: money received that no charge
 *       has used yet (a lease paid ahead or overpaid), which the owner holds for
 *       the tenant.
 *     Security Deposits Owed = the same amount as Security Deposits Held.
 *     No other liability line: nothing records a bill owed, an accrual or a
 *       loan.
 *   Equity
 *     Owner Capital = openingTotal + every expense dated on or before the date.
 *       Opening balances are money owed before the ledger began: brought in,
 *       not earned in it. Expenses are paid from outside Cash, which holds only
 *       rent received, so each is carried as the owner's own money put in.
 *     Retained Earnings = what was charged before the date's year (net of
 *       credits, reversals and opening balances) and kept from deposits, less
 *       the expenses dated then.
 *     Year-to-Date Income = the same for January 1 of the date's year through
 *       the date.
 *
 * The sheet balances by the ledger's own partition, not by a plug:
 * collectedTotal + unpaidTotal - creditBalanceTotal = chargedTotal, and
 * deposits held are on both sides, so assets less liabilities is chargedTotal
 * plus the deposit money kept, and the three equity lines sum to the same
 * because each expense enters Owner Capital and leaves an earnings line. `balanceCheck` compares the two sides to the cent.
 */
function buildLedgerBalanceSheet(input: {
	asOfDate: string;
	yearStart: string;
	asOf: LedgerPosition;
	atYearStart: LedgerPosition;
	deposits: DepositTotals;
	depositsAtYearStart: DepositTotals;
	expensesThisYear: number;
	expensesBefore: number;
}): BalanceSheetData {
	const { asOf, atYearStart, deposits, expensesThisYear, expensesBefore } =
		input;
	const earnedBefore =
		atYearStart.charged - atYearStart.opening + input.depositsAtYearStart.kept;
	const earnedThisYear =
		asOf.charged - asOf.opening + deposits.kept - earnedBefore;
	const cash = toCents(asOf.collected + deposits.kept);
	const securityDeposits = toCents(deposits.held);
	const accountsReceivable = toCents(asOf.receivable);
	const tenantCreditBalances = toCents(asOf.creditBalances);
	const totalAssets = toCents(cash + securityDeposits + accountsReceivable);
	const totalLiabilities = toCents(tenantCreditBalances + securityDeposits);
	const ownerCapital = toCents(
		asOf.opening + expensesBefore + expensesThisYear,
	);
	const retainedEarnings = toCents(earnedBefore - expensesBefore);
	const currentPeriodIncome = toCents(earnedThisYear - expensesThisYear);
	const totalEquity = toCents(
		ownerCapital + retainedEarnings + currentPeriodIncome,
	);
	return {
		period: {
			start_date: input.yearStart,
			end_date: input.asOfDate,
			label: `As of ${input.asOfDate}`,
		},
		assets: {
			currentAssets: {
				cash,
				securityDepositsHeld: securityDeposits,
				accountsReceivable,
				total: totalAssets,
			},
			totalAssets,
		},
		liabilities: {
			currentLiabilities: {
				tenantCreditBalances,
				securityDepositsOwed: securityDeposits,
				total: totalLiabilities,
			},
			totalLiabilities,
		},
		equity: {
			ownerCapital,
			retainedEarnings,
			currentPeriodIncome,
			totalEquity,
		},
		balanceCheck: toCents(totalAssets - totalLiabilities) === totalEquity,
	};
}

/**
 * The income statement on a rent-ledger basis, for a period.
 *
 * Revenue is what the ledger charged in the period: each by-type figure as of
 * the period's end less the same as of the day before it starts, so every
 * charge counts in the period of its ledger entry date, a reversal (a row like
 * any other, net of the charge it reverses within its type) in its own, and a
 * credit lowers revenue. Opening balances are not revenue: money owed before
 * the ledger began, which the balance sheet carries in owner capital.
 * Deposit money kept in the period is revenue too, on its own line, except
 * for rent owed: that rent is in the charges.
 * Expenses are the period's (get_expense_summary), one line: there is no
 * category to split them by.
 *
 * It ties to the balance sheet by construction: the by-type figures and
 * openingTotal partition chargedTotal and both read the same deposits, so this net income for January 1 to a
 * date is the balance sheet's Year-to-Date Income as of it, and for any start
 * before the ledger to December 31 its Retained Earnings the year after.
 */
function buildLedgerIncomeStatement(input: {
	period: IncomeStatementData["period"];
	end: LedgerCharges;
	before: LedgerCharges;
	depositsEnd: DepositTotals;
	depositsBefore: DepositTotals;
	expenses: number;
}): IncomeStatementData {
	const { end, before } = input;
	const rentalIncome = toCents(end.rent - before.rent);
	const lateFeesIncome = toCents(end.lateFees - before.lateFees);
	const otherIncome = toCents(end.manual - before.manual);
	const creditsIssued = toCents(end.credits - before.credits);
	const depositDeductions = toCents(
		input.depositsEnd.kept - input.depositsBefore.kept,
	);
	const totalRevenue = toCents(
		rentalIncome +
			lateFeesIncome +
			otherIncome +
			creditsIssued +
			depositDeductions,
	);
	const totalExpenses = toCents(input.expenses);
	const net = toCents(totalRevenue - totalExpenses);
	return {
		period: input.period,
		revenue: {
			rentalIncome,
			lateFeesIncome,
			otherIncome,
			creditsIssued,
			depositDeductions,
			totalRevenue,
		},
		expenses: { totalExpenses },
		netIncome: net,
	};
}

/**
 * The cash flow on a rent-ledger basis, for a period.
 *
 * Cash is the balance sheet's Cash and Security Deposits Held together, so a
 * deposit's receipt and return are flows and keeping part of one is not (it
 * moves between the two). Cash is money recorded as received, which no expense
 * is drawn from (the data model records no account an expense was
 * paid from), so the balance sheet carries every expense as the owner's own
 * money put in. On that basis:
 *   Operating: rent received in the period (collectedTotal as of its end less
 *     as of the day before it: every receipt by received date, a reversal on
 *     the day it was posted) and deposits received in; deposits returned and
 *     the period's expenses out. Rent received includes rent paid from a
 *     deposit, money that came in with the deposit, so the same amount is out
 *     as deposits applied to rent.
 *   Financing: the same expenses in, as owner funds.
 *   No investing section and no purchase, improvement, loan, mortgage or
 *   distribution line: the data model records none of them.
 *   Net cash flow is the change in the two balances, which are the balance
 *   sheet's Cash and Security Deposits Held the day before the period and on
 *   its last day.
 */
function buildLedgerCashFlow(input: {
	period: CashFlowData["period"];
	end: LedgerPosition;
	before: LedgerPosition;
	depositsEnd: DepositTotals;
	depositsBefore: DepositTotals;
	expenses: number;
}): CashFlowData {
	const { end, before, depositsEnd, depositsBefore } = input;
	const beginningCash = toCents(
		before.collected + depositsBefore.kept + depositsBefore.held,
	);
	const endingCash = toCents(
		end.collected + depositsEnd.kept + depositsEnd.held,
	);
	const netCashFlow = toCents(endingCash - beginningCash);
	const rentReceived = toCents(end.collected - before.collected);
	const depositsReceived = toCents(
		depositsEnd.received - depositsBefore.received,
	);
	const depositsReturned = toCents(
		depositsEnd.returned - depositsBefore.returned,
	);
	const depositsAppliedToRent = toCents(
		depositsEnd.appliedToRent - depositsBefore.appliedToRent,
	);
	const expensesPaid = toCents(input.expenses);
	return {
		period: input.period,
		operatingActivities: {
			rentalPaymentsReceived: rentReceived,
			depositsReceived,
			depositsReturned,
			depositsAppliedToRent,
			expensesPaid,
			netOperatingCash: toCents(netCashFlow - expensesPaid),
		},
		financingActivities: {
			ownerContributions: expensesPaid,
			netFinancingCash: expensesPaid,
		},
		netCashFlow,
		beginningCash,
		endingCash,
	};
}

/**
 * Rent received in a tax year, from the rent ledger: collectedTotal as of the
 * year's end (`taxYearEnd`: December 31, or the owner's day `today` while the
 * year runs, so a receipt dated ahead is not counted yet) less as of
 * December 31 of the year before, so every
 * receipt counts in the year it was received and a reversal in the year it
 * was posted (cash basis, the year-end report's and the tax documents'). null
 * when the server returns no ledger totals (get_billing_insights before
 * 20261110123114), so no $0 reaches a tax figure. Dollars.
 */
export async function fetchRentReceivedInYear(
	userId: string,
	year: number,
	today: string,
	what: string,
): Promise<number | null> {
	const supabase = createClient();
	const [atYearEnd, atPriorYearEnd] = await Promise.all([
		supabase.rpc("get_billing_insights", {
			owner_id_param: userId,
			end_date_param: taxYearEnd(year, today),
		}),
		supabase.rpc("get_billing_insights", {
			owner_id_param: userId,
			end_date_param: `${year - 1}-12-31`,
		}),
	]);
	if (atYearEnd.error) handlePostgrestError(atYearEnd.error, `${what} ledger`);
	if (atPriorYearEnd.error)
		handlePostgrestError(atPriorYearEnd.error, `${what} ledger`);
	const end = jsonObjectOrEmpty<Record<string, unknown>>(atYearEnd.data, {});
	const before = jsonObjectOrEmpty<Record<string, unknown>>(
		atPriorYearEnd.data,
		{},
	);
	if (
		typeof end.collectedTotal !== "number" ||
		typeof before.collectedTotal !== "number"
	) {
		return null;
	}
	return toCents(end.collectedTotal - before.collectedTotal);
}

export const financialKeys = {
	all: ["financials"] as const,
	expenseSummary: (today: string) =>
		[...financialKeys.all, "expense-summary", today] as const,
	incomeStatement: (
		params: { start_date: string; end_date: string },
		today: string,
	) => [...financialKeys.all, "income-statement", params, today] as const,
	cashFlow: (params: { start_date: string; end_date: string }, today: string) =>
		[...financialKeys.all, "cash-flow", params, today] as const,
	balanceSheet: (asOfDate: string, today: string) =>
		[...financialKeys.all, "balance-sheet", asOfDate, today] as const,
};

export const financialQueries = {
	expenseSummary: (today: string) =>
		queryOptions({
			queryKey: financialKeys.expenseSummary(today),
			queryFn: async (): Promise<ExpenseSummaryData> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user?.id)
					return {
						categories: [],
						monthly_totals: [],
						total_amount: 0,
						monthly_average: 0,
						yearOverYear: { status: "unavailable" },
					};
				const { data, error } = await supabase.rpc("get_expense_summary", {
					p_user_id: user.id,
					p_today: today,
				});
				if (error) handlePostgrestError(error, "expense summary");
				const s = jsonObjectOrEmpty<{ monthly_average?: unknown }>(data, {});
				const totals = mapExpenseSummaryTotals(data);
				return {
					categories: totals.categories,
					monthly_totals: mapExpenseMonthlyTotals(data),
					total_amount: totals.total_amount,
					monthly_average: Number(s.monthly_average ?? 0),
					yearOverYear: mapExpenseYearOverYear(data),
				};
			},
			...CACHE,
		}),

	incomeStatement: (
		params: { start_date: string; end_date: string },
		today: string,
	) =>
		queryOptions({
			queryKey: financialKeys.incomeStatement(params, today),
			queryFn: async (): Promise<IncomeStatementResult> => {
				const user = await getCachedUser();
				if (!user?.id) throw new Error("Not authenticated");
				const period = statementPeriod(params);
				const { end, before, expenses, depositsEnd, depositsBefore } =
					await fetchLedgerPeriod(user.id, params, "income statement", today);
				const atEnd = mapLedgerCharges(end);
				const atStart = mapLedgerCharges(before);
				if (atEnd === null || atStart === null) {
					return { status: "ledger-unavailable" };
				}
				return {
					status: "ready",
					statement: buildLedgerIncomeStatement({
						period,
						end: atEnd,
						before: atStart,
						depositsEnd,
						depositsBefore,
						expenses: mapExpenseTotal(expenses),
					}),
				};
			},
			...CACHE,
		}),

	cashFlow: (params: { start_date: string; end_date: string }, today: string) =>
		queryOptions({
			queryKey: financialKeys.cashFlow(params, today),
			queryFn: async (): Promise<CashFlowResult> => {
				const user = await getCachedUser();
				if (!user?.id) throw new Error("Not authenticated");
				const period = statementPeriod(params);
				const { end, before, expenses, depositsEnd, depositsBefore } =
					await fetchLedgerPeriod(user.id, params, "cash flow", today);
				const atEnd = mapLedgerPosition(end);
				const atStart = mapLedgerPosition(before);
				if (atEnd === null || atStart === null) {
					return { status: "ledger-unavailable" };
				}
				return {
					status: "ready",
					report: buildLedgerCashFlow({
						period,
						end: atEnd,
						before: atStart,
						depositsEnd,
						depositsBefore,
						expenses: mapExpenseTotal(expenses),
					}),
				};
			},
			...CACHE,
		}),

	balanceSheet: (asOfDate: string, today: string) =>
		queryOptions({
			queryKey: financialKeys.balanceSheet(asOfDate, today),
			queryFn: async (): Promise<BalanceSheetResult> => {
				const user = await getCachedUser();
				if (!user?.id) throw new Error("Not authenticated");
				const year = parseLocalYmd(asOfDate)?.getFullYear();
				if (year === undefined) {
					throw new DiagnosticError(`Invalid balance sheet date: ${asOfDate}`);
				}
				const yearStart = `${year}-01-01`;
				const priorYearEnd = `${year - 1}-12-31`;
				const supabase = createClient();
				const [
					asOfResult,
					priorYearResult,
					thisYearResult,
					beforeResult,
					depositsResult,
					priorDepositsResult,
				] = await Promise.all([
					supabase.rpc("get_billing_insights", {
						owner_id_param: user.id,
						end_date_param: asOfDate,
					}),
					supabase.rpc("get_billing_insights", {
						owner_id_param: user.id,
						end_date_param: priorYearEnd,
					}),
					supabase.rpc("get_expense_summary", {
						p_user_id: user.id,
						p_start_date: yearStart,
						p_end_date: asOfDate,
						p_today: today,
					}),
					supabase.rpc("get_expense_summary", {
						p_user_id: user.id,
						p_start_date: NO_LOWER_DATE_BOUND,
						p_end_date: priorYearEnd,
						p_today: today,
					}),
					supabase.rpc("get_deposit_totals", { p_as_of: asOfDate }),
					supabase.rpc("get_deposit_totals", { p_as_of: priorYearEnd }),
				]);
				if (asOfResult.error)
					handlePostgrestError(asOfResult.error, "balance sheet ledger");
				if (priorYearResult.error)
					handlePostgrestError(priorYearResult.error, "balance sheet ledger");
				if (thisYearResult.error)
					handlePostgrestError(thisYearResult.error, "balance sheet expenses");
				if (beforeResult.error)
					handlePostgrestError(beforeResult.error, "balance sheet expenses");
				if (depositsResult.error)
					handlePostgrestError(depositsResult.error, "balance sheet deposits");
				if (priorDepositsResult.error)
					handlePostgrestError(
						priorDepositsResult.error,
						"balance sheet deposits",
					);
				const asOf = mapLedgerPosition(asOfResult.data);
				const atYearStart = mapLedgerPosition(priorYearResult.data);
				if (asOf === null || atYearStart === null) {
					return { status: "ledger-unavailable" };
				}
				return {
					status: "ready",
					sheet: buildLedgerBalanceSheet({
						asOfDate,
						yearStart,
						asOf,
						atYearStart,
						deposits: mapDepositTotals(depositsResult.data),
						depositsAtYearStart: mapDepositTotals(priorDepositsResult.data),
						expensesThisYear: mapExpenseTotal(thisYearResult.data),
						expensesBefore: mapExpenseTotal(beforeResult.data),
					}),
				};
			},
			...CACHE,
		}),
};
