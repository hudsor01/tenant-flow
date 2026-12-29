/**
 * The year-end and tax-documents PDFs hold what their pages show.
 *
 * WHAT WENT WRONG. "Download PDF" on `/reports/year-end` and
 * `/reports/tax-documents` asked generate-pdf (Mode 1) for `year-end` and
 * `financial`, which printed `get_financial_overview` flattened into two
 * `metric | value` rows (`overview` and `highlights` as JSON text): none of the
 * figures either page shows. export-report's `year-end` type had the same
 * defect. (A `1099` type, the year-end page's 1099-NEC section, went in
 * 66.2-39 with the section: TenantFlow does not determine which vendors need
 * a 1099.)
 *
 * WHAT THIS FILE PROVES BY EXECUTION. Each page's figures come from query
 * functions in `src/hooks/api/query-keys/`: `reportAnalyticsQueries.yearEnd`
 * (the year-end page) and `financialTaxQueries.taxDocuments`
 * (the tax-documents page). The exports build their tables with
 * `_shared/tax-year-reports`. Both run here against the SAME recorded RPC
 * answers, and every assertion compares one side to the other, never to a
 * hand-copied literal:
 *   1. the RPC calls (name and arguments, so the year and the owner's day,
 *      p_today) are identical;
 *   2. every figure the page renders is a table row, in the page's order;
 *   3. an RPC shape that makes the page fail makes the export fail;
 *   4. an RPC error fails the export load, naming the RPC;
 *   5. every amount is rounded as the pages print it (`formatCurrency`), and
 *      each column carries the format the PDF and XLSX print it in.
 * The specifier carries no `.ts` extension (TS5097, see report-csv.test.ts).
 *
 * WHAT NOTHING HERE PROVES. That the functions print this table: the Deno
 * tests `supabase/functions/tests/generate-pdf-test.ts` and
 * `export-report-test.ts` drive the handlers and compare the HTML each posts
 * (`report-html.ts` has a `.ts` import, so it cannot load here).
 */

import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sortExpenseCategoriesDesc } from "#components/reports/sections/year-end-report-section-utils";
import { formatCurrency } from "#lib/utils/currency";
import type { TaxDocumentsData } from "#types/financial-statements";
import type { YearEndSummary } from "#types/reports";
import { keysetAnswerTo, keysetPage } from "#test/mocks/paged-rpc";
import { expenseCategoryLabel } from "../_shared/expense-categories";
import type {
	ReportCell,
	RpcCall,
} from "../_shared/financial-analytics-report";
import { readAllPagesOrEnd } from "../_shared/read-all-pages";
import {
	buildTaxYearReport,
	comparePropertyNames,
	comparePropertyPerformanceRows,
	isFutureTaxYear,
	keptDepositFilters,
	keptDepositTotal,
	loadTaxYearSources,
	TAX_DOCUMENTS_FORMATS,
	TAX_DOCUMENTS_HEADER,
	TAX_DOCUMENTS_REPORT_TYPE,
	TAX_YEAR_REPORT_TYPES,
	taxYearEnd,
	taxYearReportCalls,
	YEAR_END_FORMATS,
	YEAR_END_HEADER,
	YEAR_END_REPORT_TYPE,
} from "../_shared/tax-year-reports";

const { mockRpc, mockDeletedProperties, mockKeptDeposits, USER_ID } = vi.hoisted(() => ({
	mockRpc: vi.fn(),
	/** The page's read of the owner's deleted property ids: (filters) => rows. */
	mockDeletedProperties: vi.fn(),
	/** The page's read of the deposit entries kept in the year: (filters) => rows. */
	mockKeptDeposits: vi.fn(),
	USER_ID: "owner-1",
}));

vi.mock("#lib/supabase/client", async () => {
	const { pagedRpc } = await import("#test/mocks/paged-rpc");
	/** `.from("properties").select().eq().eq()[.gt()].order().limit()`, recorded. */
	const from = (table: string) => {
		const filters: Record<string, unknown> = { table };
		const chain = {
			filter: (column: string, operator: string, value: unknown) => {
				filters[`${column}.${operator}`] = value;
				return chain;
			},
			select: (columns: string) => {
				filters["select"] = columns;
				return chain;
			},
			eq: (column: string, value: unknown) => {
				filters[column] = value;
				return chain;
			},
			gt: () => chain,
			order: () => chain,
			limit: () =>
				Promise.resolve(
					table === "deposit_entries"
						? mockKeptDeposits(filters)
						: mockDeletedProperties(filters),
				),
		};
		return chain;
	};
	return { createClient: () => ({ rpc: pagedRpc(mockRpc), from }) };
});
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: USER_ID }),
}));

import { financialTaxQueries } from "#hooks/api/query-keys/expense-keys";
import { reportAnalyticsQueries } from "#hooks/api/query-keys/report-analytics-keys";

const YEAR = 2024;
/** The owner's local day both sides send as p_today. */
const TODAY = "2026-12-01";

type RpcResult = { data: unknown; error: unknown };
type RpcAnswers = Record<string, RpcResult>;

/**
 * The owner's deleted property ids, which both sides read: the key their
 * reads are recorded under, and the name a failed read must carry in the
 * export's load result (the module keeps its own copy private).
 */
const DELETED_READ = "properties";
/** The same for the deposit entries the owner kept in the year. */
const KEPT_READ = "deposit_entries";
const noneKept = () => Promise.resolve({ data: [], error: null });

function richAnswers(): RpcAnswers {
	return {
		[DELETED_READ]: { data: [], error: null },
		// Kept 450.25 for cleaning, and 80 for damage that was then reversed.
		[KEPT_READ]: {
			data: [
				{ id: "k1", amount: -450.25 },
				{ id: "k2", amount: -80 },
				{ id: "k3", amount: 80 },
			],
			error: null,
		},
		// The rent ledger as of December 31 of the year and of the year before
		// (keyed name@end_date_param): 61,200.25 received in 2024.
		"get_billing_insights@2024-12-31": {
			data: { collectedTotal: 74450.25, unpaidTotal: 300, chargedTotal: 74750.25 },
			error: null,
		},
		"get_billing_insights@2023-12-31": {
			data: { collectedTotal: 13250, unpaidTotal: 0, chargedTotal: 13250 },
			error: null,
		},
		get_expense_summary: {
			data: {
				// Category slugs (66.4 D-27); a value that is not one prints Other.
				categories: [
					{ category: "=HYPERLINK(1)", amount: 120, percentage: 0.65 },
					{ category: "mortgage_interest", amount: 9000.5, percentage: 49.05 },
					{ category: "repairs", amount: 2000, percentage: 0.15 },
				],
				monthly_totals: [],
				total_amount: 11120.5,
			},
			error: null,
		},
		get_property_performance_analytics: {
			data: [
				{
					property_id: "p1",
					property_name: "Maple Court",
					total_revenue: 36000,
					total_expenses: 9000.5,
					net_income: 26999.5,
					timeframe: "2024-01-01/2024-12-31",
				},
				{
					property_id: "p2",
					property_name: "Elm & Oak",
					total_revenue: 25200.25,
					total_expenses: 2120,
					net_income: 23080.25,
					timeframe: "2024-01-01/2024-12-31",
				},
			],
			error: null,
		},
	};
}

/** Answer by name and as-of date first (name@end_date_param), then by name. */
function answer(answers: RpcAnswers) {
	return (name: string, args?: Readonly<Record<string, unknown>>) => {
		const result =
			(args?.["end_date_param"] !== undefined
				? answers[`${name}@${String(args["end_date_param"])}`]
				: undefined) ?? answers[name];
		if (!result) throw new Error(`unexpected rpc ${name}`);
		return Promise.resolve(result);
	};
}

/** The keyset arguments of a get_property_performance_analytics call. */
const KEYSET_ARGS = ["p_keyset", "p_limit", "p_after_property_id"] as const;

function queryClient(): QueryClient {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

interface Screen {
	yearEnd: YearEndSummary;
	taxDocuments: TaxDocumentsData;
	calls: Record<"yearEnd" | "taxDocuments", RpcCall[]>;
}

/** What the pages render: their query functions, run against `answers`. */
async function screen(answers: RpcAnswers): Promise<Screen> {
	const calls: Screen["calls"] = {
		yearEnd: [],
		taxDocuments: [],
	};
	let sink: RpcCall[] = [];
	mockRpc.mockImplementation(
		(name: string, args: Readonly<Record<string, string | number>>) => {
			sink.push({ name, args });
			return answer(answers)(name, args);
		},
	);
	mockDeletedProperties.mockImplementation((filters: Record<string, unknown>) => {
		const { table: _table, select: _select, ...args } = filters;
		sink.push({
			name: DELETED_READ,
			args: args as Readonly<Record<string, string | number>>,
		});
		return answers[DELETED_READ];
	});
	mockKeptDeposits.mockImplementation((filters: Record<string, unknown>) => {
		const { table: _table, select: _select, ...args } = filters;
		sink.push({
			name: KEPT_READ,
			args: args as Readonly<Record<string, string | number>>,
		});
		return answers[KEPT_READ];
	});
	sink = calls.yearEnd;
	const yearEndResult = await queryClient().query(
		reportAnalyticsQueries.yearEnd(YEAR, TODAY),
	);
	if (yearEndResult.status !== "ready") {
		throw new Error("the year-end page shows its unavailable state");
	}
	const yearEnd = yearEndResult.summary;
	sink = calls.taxDocuments;
	const taxResult = await queryClient().query(
		financialTaxQueries.taxDocuments(YEAR, TODAY),
	);
	if (taxResult.status !== "ready") {
		throw new Error("the tax documents page shows its unavailable state");
	}
	const taxDocuments = taxResult.documents;
	return { yearEnd, taxDocuments, calls };
}

/** What an export loads and writes for one report type, against `answers`. */
async function exported(
	reportType: string,
	answers: RpcAnswers,
): Promise<{
	rows: readonly (readonly ReportCell[])[];
	formats: readonly (readonly string[])[];
	calls: RpcCall[];
	title: string;
	header: readonly string[];
}> {
	const calls: RpcCall[] = [];
	const load = await loadTaxYearSources(
		(name, args) => {
			calls.push({ name, args });
			return answer(answers)(name, args).then((r) => keysetAnswerTo(r, args));
		},
		reportType,
		USER_ID,
		YEAR,
		TODAY,
		// As export-report and generate-pdf read it: scoped by the owner id.
		() => {
			calls.push({
				name: DELETED_READ,
				args: { owner_user_id: USER_ID, status: "inactive" },
			});
			const result = answers[DELETED_READ];
			if (!result) throw new Error("no deleted-property answer");
			return Promise.resolve(result);
		},
		(page) => {
			calls.push({
				name: KEPT_READ,
				args: Object.fromEntries(
					keptDepositFilters(USER_ID, page).map(([column, operator, value]) => [
						`${column}.${operator}`,
						value,
					]),
				),
			});
			const result = answers[KEPT_READ];
			if (!result) throw new Error("no kept-deposit answer");
			return Promise.resolve(result);
		},
		readAllPagesOrEnd,
	);
	if (!load.ok) throw new Error(`load failed on ${load.rpc}`);
	const report = buildTaxYearReport(
		reportType,
		load.sources,
		YEAR,
		expenseCategoryLabel,
		TODAY,
	);
	return {
		rows: report.table.rows,
		formats: report.table.formats,
		calls,
		title: report.title,
		header: report.table.header,
	};
}

/** An amount as the pages print it (`formatCurrency`), back as a number. */
const cents = (value: number) =>
	Number(formatCurrency(value).replace(/[$,]/g, ""));
/** A call as JSON with its arguments in name order, so the order sent is moot. */
const callKey = (call: RpcCall) =>
	JSON.stringify([call.name, Object.entries(call.args).sort()]);
const distinct = (calls: readonly RpcCall[]) =>
	[...new Set(calls.map(callKey))].sort();

/** The year-end page's figures as rows, top to bottom. */
function expectedYearEndRows(page: Screen): ReportCell[][] {
	const s = page.yearEnd;
	return [
		["Summary", "Rent Received", cents(s.rentReceived), null, null, null],
		["Summary", "Deposit Money Kept", cents(s.depositsKept), null, null, null],
		[
			"Summary",
			"Operating Expenses",
			cents(s.operatingExpenses),
			null,
			null,
			null,
		],
		["Summary", "Net Income", cents(s.netIncome), null, null, null],
		...s.byProperty.map((p): ReportCell[] => [
			"By Property",
			p.propertyName,
			null,
			cents(p.rentReceived),
			cents(p.expenses),
			cents(p.netIncome),
		]),
		...sortExpenseCategoriesDesc(s.expenseByCategory).map((c): ReportCell[] => [
			"Expenses by Category",
			c.category,
			cents(c.amount),
			null,
			null,
			null,
		]),
		...(s.depositsKept !== 0
			? [
					[
						"Note",
						"Deposit money kept counts toward net income above. It isn't split by property.",
						null,
						null,
						null,
						null,
					],
				]
			: []),
	];
}

/** The tax-documents page's figures as rows, top to bottom. */
function expectedTaxRows(data: TaxDocumentsData): ReportCell[][] {
	return [
		["Summary", "Rent Received", cents(data.totals.totalIncome), null],
		["Summary", "Deposit Money Kept", cents(data.totals.depositsKept), null],
		["Summary", "Operating Expenses", cents(data.totals.totalExpenses), null],
		["Summary", "Net Income", cents(data.totals.netIncome), null],
		...data.expenseCategories.map((c): ReportCell[] => [
			"Expenses by Category",
			c.category,
			cents(c.amount),
			Number(c.percentage.toFixed(1)),
		]),
		[
			"Note",
			"TenantFlow doesn't decide which expenses are deductible; review them with your tax preparer.",
			null,
			null,
		],
	];
}

describe("tax-year reports hold their pages' figures", () => {
	beforeEach(() => {
		mockRpc.mockReset();
	});

	it("year-end", async () => {
		const page = await screen(richAnswers());
		const file = await exported(YEAR_END_REPORT_TYPE, richAnswers());
		expect(distinct(file.calls)).toEqual(distinct(page.calls.yearEnd));
		expect(file.rows).toEqual(expectedYearEndRows(page));
		expect(file.title).toContain(String(YEAR));
		// No row names a vendor as needing a 1099, and no column carries jobs
		// or a filing status.
		expect(file.header).toEqual([
			"Section",
			"Item",
			"Amount",
			"Rent Received",
			"Expenses",
			"Net Income",
		]);
		expect(JSON.stringify(file.rows)).not.toMatch(/1099|threshold/i);
	});

	it("builds no 1099 report", async () => {
		expect(TAX_YEAR_REPORT_TYPES).not.toContain("1099");
		await expect(exported("1099", richAnswers())).rejects.toMatchObject({
			message: expect.stringContaining("load failed on"),
		});
	});

	it("tax documents", async () => {
		const page = await screen(richAnswers());
		const file = await exported(TAX_DOCUMENTS_REPORT_TYPE, richAnswers());
		expect(distinct(file.calls)).toEqual(distinct(page.calls.taxDocuments));
		expect(file.rows).toEqual(expectedTaxRows(page.taxDocuments));
		// No row claims a deduction, taxable income or Schedule E category.
		expect(
			file.rows.flatMap((r) => [r[0], r[1]]).join(" "),
		).not.toMatch(/deductible expenses|deduction|taxable|schedule e/i);
		// Shares print as the page's toFixed(1): 0.15 is "0.1", not Math.round's 0.2.
		expect(file.rows.map((r) => r[3])).toContain(0.1);
	});

	it("rounds an amount as formatCurrency does", async () => {
		// 9000.505 and -199.995: Math.round wrote 9000.5 and -199.99 where the
		// pages print $9,000.51 and -$200.00.
		const answers = richAnswers();
		answers.get_property_performance_analytics = {
			data: [
				{
					property_id: "p1",
					property_name: "Maple Court",
					total_revenue: 9000.505,
					total_expenses: 9200.5,
					net_income: -199.995,
					timeframe: "2024-01-01/2024-12-31",
				},
			],
			error: null,
		};
		const page = await screen(answers);
		const file = await exported(YEAR_END_REPORT_TYPE, answers);
		expect(file.rows).toEqual(expectedYearEndRows(page));
		const maple = file.rows.find((r) => r[1] === "Maple Court");
		expect([maple?.[3], maple?.[5]]).toEqual([9000.51, -200]);
	});

	it("gives each column one format: amounts money, shares a percentage", async () => {
		expect(YEAR_END_FORMATS).toHaveLength(YEAR_END_HEADER.length);
		expect(TAX_DOCUMENTS_FORMATS).toHaveLength(TAX_DOCUMENTS_HEADER.length);
		const byColumn = (header: readonly string[], formats: readonly string[]) =>
			Object.fromEntries(header.map((h, i) => [h, formats[i]]));
		expect(byColumn(YEAR_END_HEADER, YEAR_END_FORMATS)).toEqual({
			Section: "plain",
			Item: "plain",
			Amount: "money",
			"Rent Received": "money",
			Expenses: "money",
			"Net Income": "money",
		});
		expect(byColumn(TAX_DOCUMENTS_HEADER, TAX_DOCUMENTS_FORMATS)).toEqual({
			Section: "plain",
			Item: "plain",
			Amount: "money",
			"Share of Expenses (%)": "percent",
		});
		for (const type of TAX_YEAR_REPORT_TYPES) {
			const file = await exported(type, richAnswers());
			const columns =
				type === TAX_DOCUMENTS_REPORT_TYPE
					? TAX_DOCUMENTS_FORMATS
					: YEAR_END_FORMATS;
			expect(file.formats, type).toEqual(file.rows.map(() => columns));
		}
	});

	it("reads the year asked for", () => {
		for (const type of [YEAR_END_REPORT_TYPE, TAX_DOCUMENTS_REPORT_TYPE]) {
			const expense = taxYearReportCalls(type, USER_ID, 2019, TODAY).find(
				(c) => c.name === "get_expense_summary",
			);
			expect(expense?.args, type).toEqual({
				p_user_id: USER_ID,
				p_start_date: "2019-01-01",
				p_end_date: "2019-12-31",
				p_today: TODAY,
			});
		}
		// The calendar year, not the function's trailing 30 days, and the
		// ledger as of the year's end and the year before's.
		expect(taxYearReportCalls(YEAR_END_REPORT_TYPE, USER_ID, 2019, TODAY)).toEqual([
			{
				name: "get_billing_insights",
				args: { owner_id_param: USER_ID, end_date_param: "2019-12-31" },
			},
			{
				name: "get_billing_insights",
				args: { owner_id_param: USER_ID, end_date_param: "2018-12-31" },
			},
			{
				name: "get_expense_summary",
				args: {
					p_user_id: USER_ID,
					p_start_date: "2019-01-01",
					p_end_date: "2019-12-31",
					p_today: TODAY,
				},
			},
			{
				name: "get_property_performance_analytics",
				args: {
					p_user_id: USER_ID,
					p_timeframe: "2019-01-01..2019-12-31",
					p_today: TODAY,
				},
			},
		]);
		for (const type of TAX_YEAR_REPORT_TYPES) {
			expect(
				taxYearReportCalls(type, USER_ID, 2019, TODAY).map((c) => c.name),
				type,
			).not.toContain("get_dashboard_stats");
		}
	});

	it("presents rent received, never scheduled rent, as the year's income", async () => {
		const page = await screen(richAnswers());
		// 74,450.25 - 13,250 received in 2024.
		expect(page.yearEnd.rentReceived).toBe(61200.25);
		expect(page.taxDocuments.totals.totalIncome).toBe(61200.25);
		const file = await exported(YEAR_END_REPORT_TYPE, richAnswers());
		expect(file.rows[0]).toEqual([
			"Summary",
			"Rent Received",
			61200.25,
			null,
			null,
			null,
		]);
		expect(file.header).toContain("Rent Received");
	});

	it("shows unavailable, and writes no file, without the ledger's totals", async () => {
		// get_billing_insights' body before 20261110123114.
		const answers = richAnswers();
		const before = { data: { unpaidTotal: 0, mrr: 5100 }, error: null };
		answers["get_billing_insights@2024-12-31"] = before;
		answers["get_billing_insights@2023-12-31"] = before;
		await expect(screen(answers)).rejects.toMatchObject({
			message: expect.stringContaining("unavailable state"),
		});
		for (const type of [YEAR_END_REPORT_TYPE, TAX_DOCUMENTS_REPORT_TYPE]) {
			await expect(exported(type, answers), type).rejects.toMatchObject({
				message: expect.stringContaining("rent ledger totals unavailable"),
			});
		}
	});

	it("shows unavailable, and writes no file, from the property body before 20261110123116", async () => {
		const answers = richAnswers();
		answers.get_property_performance_analytics = {
			data: [
				{
					property_id: "p1",
					property_name: "Maple Court",
					total_revenue: 0,
					total_expenses: 106,
					net_income: -106,
					timeframe: "2024-01-01..2024-12-31",
				},
			],
			error: null,
		};
		await expect(screen(answers)).rejects.toMatchObject({
			message: expect.stringContaining("year-end page shows its unavailable"),
		});
		await expect(
			exported(YEAR_END_REPORT_TYPE, answers),
		).rejects.toMatchObject({
			message: expect.stringContaining("property rent received unavailable"),
		});
	});

	it("labels each category slug from the shared list, a non-slug as Other", async () => {
		// get_expense_summary's categories are category slugs (66.4 D-27): both
		// reports print the label, never the slug or a vendor's name.
		const answers = richAnswers();
		answers.get_expense_summary = {
			data: {
				categories: [
					{ category: "mortgage_interest", amount: 1500, percentage: 75 },
					{ category: "repairs", amount: 50, percentage: 2.5 },
					{ category: "Acme Plumbing", amount: 450, percentage: 22.5 },
				],
				monthly_totals: [],
				total_amount: 2000,
			},
			error: null,
		};
		const page = await screen(answers);
		const labels = ["Mortgage interest", "Repairs", "Other"];
		expect(page.taxDocuments.expenseCategories.map((c) => c.category)).toEqual(
			labels,
		);
		expect(
			[...page.yearEnd.expenseByCategory.map((c) => c.category)].sort(),
		).toEqual([...labels].sort());
		for (const type of [YEAR_END_REPORT_TYPE, TAX_DOCUMENTS_REPORT_TYPE]) {
			const file = await exported(type, answers);
			const items = file.rows
				.filter((r) => r[0] === "Expenses by Category")
				.map((r) => r[1]);
			expect([...items].sort(), type).toEqual([...labels].sort());
			const text = JSON.stringify(file.rows);
			expect(text, type).not.toMatch(/mortgage_interest|Acme Plumbing|Vendor/);
		}
	});

	it("fails where the page fails: a non-array categories payload", async () => {
		const bad = richAnswers();
		bad.get_expense_summary = {
			data: { categories: { not: "an array" }, total_amount: 1 },
			error: null,
		};
		await expect(screen(bad)).rejects.toBeInstanceOf(Error);
		await expect(exported(YEAR_END_REPORT_TYPE, bad)).rejects.toMatchObject({
			message: expect.stringContaining("expense categories"),
		});
		await expect(
			exported(TAX_DOCUMENTS_REPORT_TYPE, bad),
		).rejects.toMatchObject({
			message: expect.stringContaining("expense categories"),
		});
	});

	it("an RPC error fails the load, naming the RPC", async () => {
		for (const [rpc, key] of [
			["get_billing_insights", "get_billing_insights@2024-12-31"],
			["get_billing_insights", "get_billing_insights@2023-12-31"],
			["get_expense_summary", "get_expense_summary"],
			[
				"get_property_performance_analytics",
				"get_property_performance_analytics",
			],
		] as const) {
			const answers = richAnswers();
			answers[key] = { data: null, error: { message: "denied" } };
			const load = await loadTaxYearSources(
				(name, args) => answer(answers)(name, args),
				YEAR_END_REPORT_TYPE,
				USER_ID,
				YEAR,
				TODAY,
				() => Promise.resolve({ data: [], error: null }),
				noneKept,
				readAllPagesOrEnd,
			);
			expect(load).toMatchObject({ ok: false, rpc });
		}
	});

	it("counts deposit money kept once, on its own line, net of reversals", async () => {
		const page = await screen(richAnswers());
		// 61,200.25 rent + 450.25 kept - 11,120.50 expenses.
		expect(page.yearEnd).toMatchObject({
			rentReceived: 61200.25,
			depositsKept: 450.25,
			netIncome: 50530,
		});
		expect(page.taxDocuments.totals).toEqual({
			totalIncome: 61200.25,
			depositsKept: 450.25,
			totalExpenses: 11120.5,
			netIncome: 50530,
		});
		// The year's deductions only, never those for rent owed (a receipt
		// already counts them) or on a deleted lease.
		expect(page.calls.taxDocuments).toContainEqual({
			name: KEPT_READ,
			args: {
				"owner_user_id.eq": USER_ID,
				"kind.eq": "deduction",
				"reason.neq": "unpaid_rent",
				"leases.lease_status.neq": "inactive",
				"entry_date.gte": "2024-01-01",
				"entry_date.lte": "2024-12-31",
			},
		});
	});

	it("reads the next page after the last id", () => {
		const page = { limit: 1000, from: "2024-01-01", to: "2024-12-31" };
		expect(keptDepositFilters(USER_ID, { ...page, afterId: "k9" }).at(-1)).toEqual(
			["id", "gt", "k9"],
		);
		expect(
			keptDepositFilters(USER_ID, { ...page, afterId: null }).map(([c]) => c),
		).not.toContain("id");
	});

	it("never turns an unreadable deposit entry into $0", async () => {
		expect(keptDepositTotal([])).toBe(0);
		expect(() => keptDepositTotal([{ id: "k1" }])).toThrowError(/no amount/);
		for (const type of TAX_YEAR_REPORT_TYPES) {
			const answers = richAnswers();
			answers[KEPT_READ] = { data: null, error: { message: "denied" } };
			await expect(exported(type, answers), type).rejects.toMatchObject({
				message: expect.stringContaining("load failed on deposit_entries"),
			});
		}
	});

	it("a failed deleted-property read fails the year-end load, naming it", async () => {
		const load = await loadTaxYearSources(
			(name, args) => answer(richAnswers())(name, args),
			YEAR_END_REPORT_TYPE,
			USER_ID,
			YEAR,
			TODAY,
			() => Promise.resolve({ data: null, error: { message: "denied" } }),
			noneKept,
			readAllPagesOrEnd,
		);
		expect(load).toMatchObject({ ok: false, rpc: DELETED_READ });
	});

	it("the tax documents report reads no deleted property", async () => {
		const read = vi.fn();
		const load = await loadTaxYearSources(
			(name, args) => answer(richAnswers())(name, args),
			TAX_DOCUMENTS_REPORT_TYPE,
			USER_ID,
			YEAR,
			TODAY,
			read,
			noneKept,
			readAllPagesOrEnd,
		);
		expect(load.ok).toBe(true);
		expect(read).not.toHaveBeenCalled();
	});
});

describe("a property the owner deleted after the year", () => {
	/**
	 * Gamma Flats received 333.00 in the year and was deleted since: the
	 * function lists it for the year (20261110123116), so the summary's rent
	 * received (61,533.25) and expenses equal the table's to the cent.
	 */
	function withDeleted(): RpcAnswers {
		const answers = richAnswers();
		answers["get_billing_insights@2024-12-31"] = {
			data: { collectedTotal: 74783.25, unpaidTotal: 300, chargedTotal: 75083.25 },
			error: null,
		};
		answers.get_expense_summary = {
			data: {
				categories: [{ category: "repairs", amount: 11132.5, percentage: 100 }],
				monthly_totals: [],
				total_amount: 11132.5,
			},
			error: null,
		};
		const rows = answers.get_property_performance_analytics?.data;
		answers.get_property_performance_analytics = {
			data: [
				...(Array.isArray(rows) ? rows : []),
				{
					property_id: "p3",
					property_name: "Gamma Flats",
					total_revenue: 333,
					total_expenses: 12,
					net_income: 321,
					timeframe: "2024-01-01/2024-12-31",
				},
			],
			error: null,
		};
		answers[DELETED_READ] = { data: [{ id: "p3" }], error: null };
		return answers;
	}

	it("is named as deleted on the page and in the file, which tie to the cent", async () => {
		const page = await screen(withDeleted());
		const file = await exported(YEAR_END_REPORT_TYPE, withDeleted());
		expect(distinct(file.calls)).toEqual(distinct(page.calls.yearEnd));
		expect(file.rows).toEqual(expectedYearEndRows(page));
		// By name, as both sides sort the keyset-paged rows.
		expect(page.yearEnd.byProperty.map((p) => p.propertyName)).toEqual([
			"Elm & Oak",
			"Gamma Flats (deleted)",
			"Maple Court",
		]);
		const sum = (pick: (p: YearEndSummary["byProperty"][number]) => number) =>
			Math.round(
				page.yearEnd.byProperty.reduce((total, p) => total + pick(p), 0) * 100,
			);
		expect(Math.round(page.yearEnd.rentReceived * 100)).toBe(6_153_325);
		expect(sum((p) => p.rentReceived)).toBe(6_153_325);
		expect(sum((p) => p.expenses)).toBe(
			Math.round(page.yearEnd.operatingExpenses * 100),
		);
		const fileSum = (column: number) =>
			Math.round(
				file.rows
					.filter((r) => r[0] === "By Property")
					.reduce((total, r) => total + Number(r[column]), 0) * 100,
			);
		const summary = (item: string) =>
			Math.round(
				Number(file.rows.find((r) => r[0] === "Summary" && r[1] === item)?.[2]) *
					100,
			);
		expect(fileSum(3)).toBe(summary("Rent Received"));
		expect(fileSum(4)).toBe(summary("Operating Expenses"));
		expect(file.rows.map((r) => r[1])).toContain("Gamma Flats (deleted)");
	});

	it("is not named as deleted when the owner still has it", async () => {
		const answers = withDeleted();
		answers[DELETED_READ] = { data: [], error: null };
		const file = await exported(YEAR_END_REPORT_TYPE, answers);
		expect(file.rows.map((r) => r[1])).toContain("Gamma Flats");
		expect(file.rows.map((r) => r[1])).not.toContain("Gamma Flats (deleted)");
	});
});

describe("the year-end export's By Property table", () => {
	function portfolio(count: number) {
		return Array.from({ length: count }, (_, at) => ({
			property_id: `p${String(at).padStart(4, "0")}`,
			property_name: `Lot ${String(at).padStart(4, "0")}`,
			occupancy_rate: 0,
			total_revenue: 0,
			total_expenses: 0,
			net_income: 0,
			timeframe: `${YEAR}-01-01/${YEAR}-12-31`,
		}));
	}

	/**
	 * Loads the year-end report over `rows`, a server that caps a request at
	 * 1000 rows; `between` runs after each property page is read.
	 */
	async function byPropertyOver(
		rows: Array<Record<string, unknown>>,
		between: (pageIndex: number) => void = () => {},
		deleted: RpcResult = { data: [], error: null },
	) {
		const pages: Array<Readonly<Record<string, unknown>>> = [];
		const deletedPages: Array<{ afterId: string | null; limit: number }> = [];
		const load = await loadTaxYearSources(
			async (name, args) => {
				if (name !== "get_property_performance_analytics") {
					return answer(answers)(name, args);
				}
				// Only the RPC's keyset arguments page it: a call without them
				// is answered with a short table, which the tests would see.
				if (args["p_keyset"] !== true) {
					return { data: rows.slice(0, 100), error: null };
				}
				const keyset = Object.fromEntries(
					KEYSET_ARGS.flatMap((key) =>
						key in args ? [[key, args[key]]] : [],
					),
				);
				pages.push(keyset);
				const answer_ = keysetAnswerTo(
					{ data: rows.map((row) => ({ ...row })), error: null },
					{
						...args,
						p_limit: Math.min(Number(args["p_limit"] ?? 1000), 1000),
					},
				);
				between(pages.length - 1);
				return answer_;
			},
			YEAR_END_REPORT_TYPE,
			USER_ID,
			YEAR,
			TODAY,
			async (page) => {
				deletedPages.push(page);
				return keysetPage(deleted, {
					...(page.afterId === null
						? {}
						: { after: { column: "id", value: page.afterId } }),
					order: "id",
					limit: page.limit,
				});
			},
			noneKept,
			readAllPagesOrEnd,
		);
		if (!load.ok) throw new Error(`load failed on ${load.rpc}`);
		const report = buildTaxYearReport(
			YEAR_END_REPORT_TYPE,
			load.sources,
			YEAR,
			expenseCategoryLabel,
			TODAY,
		);
		return {
			names: report.table.rows
				.filter((r) => r[0] === "By Property")
				.map((r) => r[1]),
			pages,
			deletedPages,
		};
	}

	const answers = richAnswers();

	it("holds every property past one page, in keyset pages, by name", async () => {
		const { names, pages } = await byPropertyOver(portfolio(1005));
		expect(names).toHaveLength(1005);
		expect(names.at(-1)).toBe("Lot 1004");
		expect(pages).toEqual([
			{ p_keyset: true, p_limit: 1000 },
			{ p_keyset: true, p_limit: 1000, p_after_property_id: "p0999" },
		]);
	});

	// 66.4-22 review cycle 4: offset pages over the name order moved a
	// property renamed between two reads across the boundary, reading it
	// twice or not at all. Keyset pages on property_id read each once.
	it("reads a property renamed between two pages exactly once", async () => {
		const rows = portfolio(1005);
		const { names } = await byPropertyOver(rows, (pageIndex) => {
			if (pageIndex !== 0) return;
			const first = rows.find((r) => r.property_id === "p0000");
			const last = rows.find((r) => r.property_id === "p1004");
			if (first) first.property_name = "Zinnia Court";
			if (last) last.property_name = "Aspen Row";
		});
		expect(names).toHaveLength(1005);
		expect(new Set(names).size).toBe(1005);
		expect(names[0]).toBe("Aspen Row");
		expect(names).toContain("Lot 0000");
	});

	it("reads the deleted property ids in keyset pages on id", async () => {
		const ids = Array.from({ length: 1001 }, (_, at) => ({
			id: `d${String(at).padStart(4, "0")}`,
		}));
		const { deletedPages } = await byPropertyOver(portfolio(3), undefined, {
			data: ids,
			error: null,
		});
		expect(deletedPages).toEqual([
			{ afterId: null, limit: 1000 },
			{ afterId: "d0999", limit: 1000 },
		]);
	});

	// 66.4-22 review cycle 15: a row without its key on a later page ended
	// the read with that page alone, a short table read as the whole one.
	it("fails the load on a row without its property id on a later page", async () => {
		const first = portfolio(1000);
		const load = await loadTaxYearSources(
			async (name, args) => {
				if (name !== "get_property_performance_analytics") {
					return answer(answers)(name, args);
				}
				return args["p_after_property_id"] === undefined
					? { data: first, error: null }
					: {
							data: [{ ...first[0], property_id: null }],
							error: null,
						};
			},
			YEAR_END_REPORT_TYPE,
			USER_ID,
			YEAR,
			TODAY,
			async () => ({ data: [], error: null }),
			noneKept,
			readAllPagesOrEnd,
		);
		expect(load).toMatchObject({
			ok: false,
			rpc: "get_property_performance_analytics",
		});
	});

	it("fails the load on a property page out of id order, never a short table", async () => {
		const load = await loadTaxYearSources(
			async (name, args) => {
				if (name !== "get_property_performance_analytics") {
					return answer(answers)(name, args);
				}
				return { data: [...portfolio(2)].reverse(), error: null };
			},
			YEAR_END_REPORT_TYPE,
			USER_ID,
			YEAR,
			TODAY,
			async () => ({ data: [], error: null }),
			noneKept,
			readAllPagesOrEnd,
		);
		expect(load).toMatchObject({
			ok: false,
			rpc: "get_property_performance_analytics",
		});
	});
});

// 66.4-22 review cycle 30: the year-end rows compared plain strings, so
// "Unit 10" came before "Unit 2" there while every picker put it after.
describe("property name order", () => {
	const NAMES = ["unit 10", "Unit 2", "Élan Court", "elm Court", "Unit 1"];
	const ORDER = ["Élan Court", "elm Court", "Unit 1", "Unit 2", "unit 10"];

	it("counts numbers by value and ignores case, in the rows and the pickers alike", () => {
		expect([...NAMES].sort(comparePropertyNames)).toEqual(ORDER);
		const rows = NAMES.map((property_name, index) => ({
			property_name,
			property_id: `00000000-0000-4000-8000-00000000000${index}`,
		}));
		expect(
			rows.sort(comparePropertyPerformanceRows).map((row) => row.property_name),
		).toEqual(ORDER);
	});

	it("is what the pickers sort with", async () => {
		const { readFileSync } = await import("node:fs");
		const keys = readFileSync("src/hooks/api/query-keys/property-keys.ts", "utf8");
		expect(keys).toContain("return comparePropertyNames(a.name, b.name);");
		expect(keys).not.toContain("localeCompare");
	});
});

// 66.4-22 review cycle 34: the running tax year counted every expense dated
// through December 31, one recorded ahead included. Every window ends on
// the owner's day while the year runs, rent and expenses alike.
describe("the tax year's end", () => {
	it("is December 31 of a year that has ended, and today while it runs", () => {
		expect(taxYearEnd(2025, "2026-06-01")).toBe("2025-12-31");
		expect(taxYearEnd(2026, "2026-06-01")).toBe("2026-06-01");
		expect(taxYearEnd(2026, "2026-12-31")).toBe("2026-12-31");
		expect(isFutureTaxYear(2027, "2026-12-31")).toBe(true);
		expect(isFutureTaxYear(2026, "2026-01-01")).toBe(false);
	});

	it("ends every call of a running year on the owner's day", () => {
		const calls = taxYearReportCalls(
			YEAR_END_REPORT_TYPE,
			USER_ID,
			2026,
			"2026-06-01",
		);
		const args = calls.map((call) => call.args);
		expect(args).toContainEqual({
			owner_id_param: USER_ID,
			end_date_param: "2026-06-01",
		});
		expect(args).toContainEqual({
			owner_id_param: USER_ID,
			end_date_param: "2025-12-31",
		});
		expect(args).toContainEqual(
			expect.objectContaining({
				p_start_date: "2026-01-01",
				p_end_date: "2026-06-01",
			}),
		);
		expect(args).toContainEqual(
			expect.objectContaining({ p_timeframe: "2026-01-01..2026-06-01" }),
		);
	});
});

