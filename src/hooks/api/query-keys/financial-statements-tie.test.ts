/**
 * The three statements tie (66.2-39 part L).
 *
 * The income statement used to present scheduled rent (active leases' rent
 * times twelve) as any period's revenue and the cash flow scheduled rent as
 * rent received, while the balance sheet read the rent ledger as of its date:
 * the same owner's three statements described three different businesses. All
 * three now read the ledger through get_billing_insights as of a date, so:
 *   - the income statement's net income for January 1 to a date is the balance
 *     sheet's Year-to-Date Income as of that date;
 *   - its net income from before the ledger began to December 31 is the
 *     balance sheet's Retained Earnings the next year;
 *   - the cash flow's opening and closing balances are the balance sheet's
 *     Cash and deposits held the day before its period and on its last day,
 *     and its net cash flow their difference.
 *
 * A fake ledger answers each call as production's 20261110123114 body would,
 * from one list of dated rows: every row dated on or before end_date_param
 * counts at its signed amount (a reversal is a row like any other). One
 * lease, so the per-lease floors are the whole ledger's.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRpc } = vi.hoisted(() => ({ mockRpc: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc: mockRpc }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));

import { buildCashFlowView } from "#app/(owner)/reports/cash-flow/cash-flow-view";
import { financialQueries } from "./financial-keys";

type ChargeType = "rent" | "late_fee" | "manual_charge" | "credit" | "opening";

/** Dated ledger rows: charges by entry date, receipts by received date. */
const CHARGES: ReadonlyArray<{
	date: string;
	type: ChargeType;
	amount: number;
}> = [
	{ date: "2025-06-01", type: "opening", amount: 500 },
	{ date: "2025-06-01", type: "rent", amount: 1200 },
	{ date: "2025-07-01", type: "rent", amount: 1200 },
	{ date: "2025-07-06", type: "late_fee", amount: 75 },
	{ date: "2025-08-01", type: "rent", amount: 1200 },
	// A rent charge and its reversal, both dated its period (reverse_charge).
	{ date: "2025-09-01", type: "rent", amount: 1200 },
	{ date: "2025-09-01", type: "rent", amount: -1200 },
	{ date: "2025-12-15", type: "credit", amount: -150 },
	{ date: "2026-01-01", type: "rent", amount: 1250 },
	{ date: "2026-01-20", type: "manual_charge", amount: 89.99 },
	{ date: "2026-02-01", type: "rent", amount: 1250 },
	{ date: "2026-02-06", type: "late_fee", amount: 50 },
	// A late fee dated in March whose reversal was posted in April.
	{ date: "2026-03-06", type: "late_fee", amount: 50 },
	{ date: "2026-04-02", type: "late_fee", amount: -50 },
	{ date: "2026-03-01", type: "rent", amount: 1250 },
	{ date: "2026-03-10", type: "credit", amount: -25.5 },
];

const RECEIPTS: ReadonlyArray<{ date: string; amount: number }> = [
	{ date: "2025-06-03", amount: 1700 },
	{ date: "2025-07-10", amount: 1275 },
	{ date: "2025-09-02", amount: 1200 },
	// The September receipt's reversal, posted the day the charge was reversed.
	{ date: "2025-09-20", amount: -1200 },
	{ date: "2025-12-30", amount: 1300 },
	{ date: "2026-01-05", amount: 1250 },
	{ date: "2026-02-15", amount: 1000.01 },
	{ date: "2026-03-31", amount: 1300 },
];

const EXPENSES: ReadonlyArray<{ date: string; amount: number }> = [
	{ date: "2025-06-20", amount: 310.25 },
	{ date: "2025-11-11", amount: 99.99 },
	{ date: "2026-01-15", amount: 120 },
	{ date: "2026-03-31", amount: 45.45 },
	{ date: "2026-04-01", amount: 999 },
];

type DepositFigure = "received" | "kept" | "appliedToRent" | "returned";

/**
 * Dated deposit entries, as get_deposit_totals adds them: each at its signed
 * amount within its figure. Empty unless a test sets them.
 */
let deposits: ReadonlyArray<{
	date: string;
	figure: DepositFigure;
	amount: number;
}> = [];

function depositTotals(asOf: string) {
	const of = (figure: DepositFigure) =>
		sum(
			deposits
				.filter((d) => d.figure === figure && d.date <= asOf)
				.map((d) => d.amount),
		);
	return {
		received: of("received"),
		kept: of("kept"),
		appliedToRent: of("appliedToRent"),
		returned: of("returned"),
	};
}

/** The owner's local day every statement is read on (66.3.1). */
const TODAY = "2026-12-01";

const sum = (values: readonly number[]) =>
	Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;

/** get_billing_insights with end_date_param alone, from the rows above. */
function billingInsightsAsOf(end: string) {
	const charges = CHARGES.filter((c) => c.date <= end);
	const byType = (type: ChargeType) =>
		sum(charges.filter((c) => c.type === type).map((c) => c.amount));
	const chargedTotal = sum(charges.map((c) => c.amount));
	const collectedTotal = sum(
		RECEIPTS.filter((r) => r.date <= end).map((r) => r.amount),
	);
	return {
		totalRevenue: 15000,
		mrr: 1250,
		chargedTotal,
		collectedTotal,
		unpaidTotal: Math.max(sum([chargedTotal, -collectedTotal]), 0),
		creditBalanceTotal: Math.max(sum([collectedTotal, -chargedTotal]), 0),
		openingTotal: byType("opening"),
		rentChargedTotal: byType("rent"),
		lateFeeChargedTotal: byType("late_fee"),
		manualChargedTotal: byType("manual_charge"),
		creditTotal: byType("credit"),
	};
}

/** get_expense_summary's total for an inclusive range ('-infinity' allowed). */
function expenseSummary(start: string, end: string) {
	const from = start === "-infinity" ? "" : start;
	return {
		total_amount: sum(
			EXPENSES.filter((e) => e.date >= from && e.date <= end).map(
				(e) => e.amount,
			),
		),
		categories: [],
		monthly_totals: [],
		monthly_average: 0,
	};
}

beforeEach(() => {
	deposits = [];
	mockRpc.mockReset();
	mockRpc.mockImplementation(
		async (name: string, args: Record<string, unknown>) => {
			if (name === "get_billing_insights") {
				return {
					data: billingInsightsAsOf(String(args.end_date_param)),
					error: null,
				};
			}
			if (name === "get_expense_summary") {
				if (args.p_today !== TODAY) {
					throw new Error(`get_expense_summary without the owner's day`);
				}
				return {
					data: expenseSummary(
						String(args.p_start_date),
						String(args.p_end_date),
					),
					error: null,
				};
			}
			if (name === "get_deposit_totals") {
				return { data: depositTotals(String(args.p_as_of)), error: null };
			}
			throw new Error(`the statements read no ${name}`);
		},
	);
});

async function balanceSheet(asOf: string) {
	const result = await new QueryClient().query(
		financialQueries.balanceSheet(asOf, TODAY),
	);
	if (result.status !== "ready") throw new Error("expected a sheet");
	return result.sheet;
}

async function incomeStatement(start_date: string, end_date: string) {
	const result = await new QueryClient().query(
		financialQueries.incomeStatement({ start_date, end_date }, TODAY),
	);
	if (result.status !== "ready") throw new Error("expected a statement");
	return result.statement;
}

async function cashFlow(start_date: string, end_date: string) {
	const result = await new QueryClient().query(
		financialQueries.cashFlow({ start_date, end_date }, TODAY),
	);
	if (result.status !== "ready") throw new Error("expected a report");
	return result.report;
}

describe("the statements tie", () => {
	it("the income statement's net income for the year to date is the sheet's Year-to-Date Income", async () => {
		const sheet = await balanceSheet("2026-03-31");
		const statement = await incomeStatement("2026-01-01", "2026-03-31");
		// 1250 + 89.99 + 1250 + 50 + 50 + 1250 - 25.5 charged (the April
		// reversal is after the date), less 120 + 45.45 of expenses.
		expect(statement.revenue.totalRevenue).toBe(3914.49);
		expect(statement.netIncome).toBe(3749.04);
		expect(sheet.equity.currentPeriodIncome).toBe(statement.netIncome);
	});

	it("the income statement's net income before the year is the sheet's Retained Earnings", async () => {
		const sheet = await balanceSheet("2026-03-31");
		const statement = await incomeStatement("2000-01-01", "2025-12-31");
		// 1200 * 4 - 1200 + 75 - 150 charged (the 500 opening is not revenue),
		// less 310.25 + 99.99 of expenses.
		expect(statement.revenue.totalRevenue).toBe(3525);
		expect(statement.netIncome).toBe(3114.76);
		expect(sheet.equity.retainedEarnings).toBe(statement.netIncome);
	});

	it("ties for a month that ends a year and for one that starts it", async () => {
		const december = await balanceSheet("2025-12-31");
		expect(december.equity.currentPeriodIncome).toBe(
			(await incomeStatement("2025-01-01", "2025-12-31")).netIncome,
		);
		const january = await balanceSheet("2026-01-31");
		expect(january.equity.currentPeriodIncome).toBe(
			(await incomeStatement("2026-01-01", "2026-01-31")).netIncome,
		);
		expect(january.equity.retainedEarnings).toBe(
			(await incomeStatement("2000-01-01", "2025-12-31")).netIncome,
		);
	});

	it("the cash flow's balances are the sheet's Cash either side of its period", async () => {
		const report = await cashFlow("2026-02-01", "2026-03-31");
		const opening = await balanceSheet("2026-01-31");
		const closing = await balanceSheet("2026-03-31");
		expect(report.beginningCash).toBe(opening.assets.currentAssets.cash);
		expect(report.endingCash).toBe(closing.assets.currentAssets.cash);
		// Received February 15 and March 31, the period's last day.
		expect(report.operatingActivities.rentalPaymentsReceived).toBe(2300.01);
		expect(report.netCashFlow).toBe(
			Math.round((report.endingCash - report.beginningCash) * 100) / 100,
		);
		// The period's one expense, paid with the owner's funds, as the sheet
		// carries it.
		expect(report.operatingActivities.expensesPaid).toBe(45.45);
		expect(report.financingActivities.ownerContributions).toBe(45.45);
	});

	it("counts a reversal in the period it was posted in, as the sheet does", async () => {
		const march = await incomeStatement("2026-03-01", "2026-03-31");
		const april = await incomeStatement("2026-04-01", "2026-04-30");
		expect(march.revenue.lateFeesIncome).toBe(50);
		expect(april.revenue.lateFeesIncome).toBe(-50);
		const september = await cashFlow("2025-09-01", "2025-09-30");
		expect(september.operatingActivities.rentalPaymentsReceived).toBe(0);
	});

	it("leaves opening balances out of revenue, as the sheet carries them in capital", async () => {
		const june = await incomeStatement("2025-06-01", "2025-06-30");
		expect(june.revenue.totalRevenue).toBe(1200);
		const sheet = await balanceSheet("2025-06-30");
		expect(sheet.equity.currentPeriodIncome).toBe(june.netIncome);
		expect(sheet.equity.ownerCapital).toBe(810.25);
	});
});

describe("security deposits (66.6 DEP-04)", () => {
	// Received, partly kept, the 1250 March receipt's 250 paid from it, partly
	// returned; and a February deduction whose reversal was posted in March.
	const EVERY_KIND: typeof deposits = [
		{ date: "2025-06-01", figure: "received", amount: 1500 },
		{ date: "2025-12-31", figure: "kept", amount: 100.1 },
		{ date: "2026-02-10", figure: "kept", amount: 80 },
		{ date: "2026-03-05", figure: "kept", amount: -80 },
		{ date: "2026-03-31", figure: "appliedToRent", amount: 250 },
		{ date: "2026-03-31", figure: "kept", amount: 200.2 },
		{ date: "2026-03-31", figure: "returned", amount: 400 },
	];

	it("lists what is held on both sides, apart from cash, and moves what is kept to cash", async () => {
		const without = await balanceSheet("2026-03-31");
		deposits = EVERY_KIND;
		const sheet = await balanceSheet("2026-03-31");
		// 1500 - 100.10 - 200.20 - 250 - 400
		expect(sheet.assets.currentAssets.securityDepositsHeld).toBe(549.7);
		expect(sheet.liabilities.currentLiabilities.securityDepositsOwed).toBe(
			549.7,
		);
		expect(sheet.assets.currentAssets.cash).toBe(
			sum([without.assets.currentAssets.cash, 300.3]),
		);
		expect(sheet.assets.totalAssets).toBe(
			sum([without.assets.totalAssets, 300.3, 549.7]),
		);
		expect(sheet.equity.totalEquity).toBe(
			sum([without.equity.totalEquity, 300.3]),
		);
	});

	it("balances on every day an entry falls on, and the day before", async () => {
		deposits = EVERY_KIND;
		for (const day of [
			"2025-05-31",
			"2025-06-01",
			"2025-12-30",
			"2025-12-31",
			"2026-02-10",
			"2026-03-04",
			"2026-03-05",
			"2026-03-31",
		])
			expect(await balanceSheet(day)).toMatchObject({ balanceCheck: true });
	});

	it("counts what is kept as income in its period, and rent paid from a deposit not again", async () => {
		const without = await incomeStatement("2026-01-01", "2026-03-31");
		deposits = EVERY_KIND;
		const statement = await incomeStatement("2026-01-01", "2026-03-31");
		expect(statement.revenue.depositDeductions).toBe(200.2);
		expect(statement.netIncome).toBe(sum([without.netIncome, 200.2]));
		const march = await incomeStatement("2026-03-01", "2026-03-31");
		expect(march.revenue.depositDeductions).toBe(120.2);
		const sheet = await balanceSheet("2026-03-31");
		expect(sheet.equity.currentPeriodIncome).toBe(statement.netIncome);
		expect(sheet.equity.retainedEarnings).toBe(
			(await incomeStatement("2000-01-01", "2025-12-31")).netIncome,
		);
	});

	it("runs the cash flow between the sheet's cash and deposits held, line by line", async () => {
		deposits = EVERY_KIND;
		const report = await cashFlow("2026-02-01", "2026-03-31");
		for (const [day, balance] of [
			["2026-01-31", report.beginningCash],
			["2026-03-31", report.endingCash],
		] as const) {
			const { cash, securityDepositsHeld } = (await balanceSheet(day)).assets
				.currentAssets;
			expect(balance).toBe(sum([cash, securityDepositsHeld]));
		}
		const { operatingActivities: operating, financingActivities } = report;
		expect(operating).toMatchObject({
			rentalPaymentsReceived: 2300.01,
			depositsReceived: 0,
			depositsReturned: 400,
			depositsAppliedToRent: 250,
		});
		// 2300.01 received, 250 of it money that came in with the deposit.
		expect(report.netCashFlow).toBe(1650.01);
		expect(
			sum([operating.netOperatingCash, financingActivities.netFinancingCash]),
		).toBe(report.netCashFlow);
		const june = await cashFlow("2025-06-01", "2025-06-30");
		expect(june.operatingActivities.depositsReceived).toBe(1500);
		expect(june.netCashFlow).toBe(3200);
		// The page's own totals differ by the same amount.
		const view = buildCashFlowView(report);
		expect(sum([view.totalInflows, -view.totalOutflows])).toBe(
			report.netCashFlow,
		);
		expect(view.outflowItems.map((i) => [i.category, i.amount])).toEqual([
			["Expenses", 45.45],
			["Deposits Returned", 400],
			["Deposits Applied to Rent", 250],
		]);
	});

	it("fails rather than show $0 when the totals are missing", async () => {
		const answer = mockRpc.getMockImplementation();
		mockRpc.mockImplementation(async (name: string, args: object) =>
			name === "get_deposit_totals"
				? { data: { received: 1500 }, error: null }
				: answer?.(name, args),
		);
		await expect(balanceSheet("2026-03-31")).rejects.toMatchObject({
			message: expect.stringContaining("get_deposit_totals"),
		});
	});
});
