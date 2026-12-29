/**
 * The year-end and tax-documents pages as export tables, as pure
 * functions: the RPCs each page reads, how to load them, and the figures the
 * page renders from them, one table row per figure.
 *
 * THIS MODULE HAS NO RUNTIME DEPENDENCY. Its only import is type-only (erased),
 * it references no runtime global (no Deno namespace, no Response, no network:
 * the RPC caller is passed in; `Intl` is the language's own), so `__tests__/tax-year-reports.test.ts` imports
 * it from Vitest next to the pages' own query functions. Do not add a value
 * import.
 *
 * Callers: `generate-pdf/index.ts` (Mode 1: the year-end page's and the tax
 * documents page's "Download PDF") and `export-report/index.ts` (the same
 * report types as CSV, XLSX and PDF). The app imports it too: its query
 * functions and mappers name vendors and properties through
 * `expenseVendorLabel` and `propertyReportName`, the tax documents page and
 * the generated reports print `EXPENSES_BY_CATEGORY_SECTION` and
 * `DEDUCTIBILITY_NOTE`, and `report-keys.ts` sends the report types and names
 * the PDF with `taxYearReportFilename`.
 *
 * CATEGORIES. get_expense_summary's categories are expense category slugs
 * (66.4 D-27). Both reports print each through the `categoryName` its caller
 * passes to `buildTaxYearReport`: `expenseCategoryLabel` from
 * `expense-categories.ts`, the one list the pages label from. It is passed in,
 * not imported, so this module keeps its type-only import.
 *
 * THE SCREEN IS THE SPEC. Each report makes the calls its page makes, with the
 * same arguments, and derives each figure the same way:
 *   - `year-end` is `/reports/year-end`:
 *     `reportAnalyticsQueries.yearEnd(year, today)` (get_billing_insights as of
 *     the year's end (`taxYearEnd`) and December 31 of the year before,
 *     get_expense_summary and get_property_performance_analytics from
 *     January 1 to the year's end),
 *     `src/hooks/api/query-keys/report-analytics-keys.ts`.
 *     Rows: the three summary cards, the By Property table and the Expenses
 *     by Category (largest first, as the page sorts it).
 *   - `financial` is `/reports/tax-documents` (the wire name predates the
 *     page): `financialTaxQueries.taxDocuments(year, today)` (the two
 *     get_billing_insights calls, get_expense_summary for the year),
 *     `src/hooks/api/query-keys/expense-keys.ts`.
 *     Rows: the three summary cards, the Expenses by Category, and the note that
 *     TenantFlow does not decide which expenses are deductible
 *     (DEDUCTIBILITY_NOTE).
 * Both also read the deposit money the owner kept in the year
 * (`keptDepositFilters`, `keptDepositTotal`): the security deposit deductions
 * other than rent owed, net of their reversals, by the rule
 * get_deposit_totals' `kept` applies for the income statement. That function
 * reads auth.uid(), which the exports' service-role client has none of, so it
 * would answer 0 there: page and file read the entries instead. A deduction
 * for rent owed already posted a rent receipt, so it is rent received.
 * Income is rent received, from the rent ledger: collectedTotal as of the
 * year's end (`taxYearEnd`: December 31, or today while the year runs) less
 * as of December 31 of the year before (cash basis), and each property's
 * receipts from January 1 to the year's end (20261110123116). For a year
 * the function lists every property with a receipt or an expense in it, one
 * the owner has deleted since included, so the summary and the table tie to
 * the cent; the row does not say which is deleted, so the year-end report
 * also reads the owner's deleted property ids (`properties.status`) and names
 * each such row through `propertyReportName`, the page's label. When the
 * server cannot report them yet (get_billing_insights before 20261110123114,
 * or a property row whose `timeframe` is not the year), the page says so and
 * the report throws, so no file ever presents $0 as a tax year's income.
 * The test runs each page query and this module against the same RPC answers
 * and asserts the calls are identical and every figure matches.
 *
 * NUMBERS. Every amount is dollars, rounded to cents as the pages'
 * `formatCurrency` (`Intl.NumberFormat`) rounds them; a share is a percentage
 * rounded to one decimal with the page's own `toFixed(1)`. Each column has one format (`YEAR_END_FORMATS`, `TAX_DOCUMENTS_FORMATS`):
 * the PDF prints money and shares as the pages do, the CSV writes the raw
 * number, the XLSX gives money a currency number format.
 */

import type {
	CategoryNamer,
	FinancialAnalyticsTable,
	ReportCell,
	ReportCellFormat,
	RpcCall,
	RpcCaller,
} from "./financial-analytics-report.ts";
import type { readAllPagesOrEnd } from "./read-all-pages.ts";

/**
 * The rows one keyset page of get_property_performance_analytics asks for
 * (`propertyPerformancePageArgs`). A pager reading those pages takes it as
 * its page size: it reads a shorter page as the last one.
 */
export const PROPERTY_PAGE_SIZE = 1000;

/**
 * The label map for a property's status in a report: a property the owner
 * has soft-deleted (status 'inactive') keeps its rows for a period it was in,
 * and its name says it is deleted. Every surface that lists a period's
 * property rows names a property through `propertyReportName`: the year-end
 * page, its CSV, the tax-preparation and property portfolio exports, and this
 * module's year-end table.
 */
const PROPERTY_STATUS_REPORT_LABELS: Readonly<Record<string, string>> = {
	inactive: "deleted",
};

/** A property's name as a report prints it: "Gamma Flats (deleted)". */
export function propertyReportName(name: string, status: string): string {
	const label = PROPERTY_STATUS_REPORT_LABELS[status];
	return label === undefined ? name : `${name} (${label})`;
}

/**
 * The name of the expenses with no vendor recorded. get_maintenance_analytics'
 * vendor_performance puts an expense whose vendor is NULL, empty or only
 * spaces under a NULL vendor (20261110123122), a key no vendor's name can
 * take; the body before folded them into "Other", merging them with a vendor
 * the owner named "Other". Every surface that lists vendors names them through
 * `expenseVendorLabel`. get_expense_summary's categories are category slugs
 * since 66.4 (D-27), labelled by `expenseCategoryLabel`, never by this.
 */
export const NO_VENDOR_LABEL = "No vendor recorded";

/**
 * The tax-documents page and every file of it list each category's expenses
 * for the year, and TenantFlow does not determine which are deductible: they
 * were listed under "Deductible Expenses — Schedule E" with every expense
 * marked deductible. They are listed as "Expenses by Category" with this one
 * note, read by the page, its PDF and the export-report files.
 */
export const EXPENSES_BY_CATEGORY_SECTION = "Expenses by Category";
export const DEDUCTIBILITY_NOTE =
	"TenantFlow doesn't decide which expenses are deductible; review them with your tax preparer.";

/** A vendor's name as the owner entered it, or NO_VENDOR_LABEL for none. */
export function expenseVendorLabel(vendor: unknown): string {
	return typeof vendor === "string" && vendor.trim() !== ""
		? vendor
		: NO_VENDOR_LABEL;
}

/**
 * One keyset page of the owner's deleted property ids, as
 * `supabase.from("properties").select("id").eq("owner_user_id", <the
 * validated owner>).eq("status", "inactive")[.gt("id", afterId)].order("id")
 * .limit(limit)` reads it.
 */
export type DeletedPropertyReader = (page: {
	readonly afterId: string | null;
	readonly limit: number;
}) => PromiseLike<{ data: unknown; error: unknown }>;

/**
 * A row's own line in every tax-year report: money kept from security deposits
 * for cleaning, damage or another reason. It is part of net income, as on the
 * income statement.
 */
export const DEPOSITS_KEPT_LABEL = "Deposit Money Kept";

/** Why the By Property rows add up to less than net income. */
export const DEPOSITS_KEPT_NOTE =
	"Deposit money kept counts toward net income above. It isn't split by property.";

/** The columns `keptDepositTotal` sums, and the lease its rows filter on. */
export const KEPT_DEPOSIT_SELECT = "id, amount, leases!inner(lease_status)";

/** One keyset page of the owner's kept deposit entries for a tax year. */
export interface KeptDepositPage {
	readonly afterId: string | null;
	readonly limit: number;
	readonly from: string;
	readonly to: string;
}

/** Reads one page, filtered by `keptDepositFilters`. */
export type KeptDepositReader = (
	page: KeptDepositPage,
) => PromiseLike<{ data: unknown; error: unknown }>;

/**
 * The filters of one page, `[column, operator, value]`, which each caller
 * applies in order to `from("deposit_entries").select(KEPT_DEPOSIT_SELECT)`:
 * the owner's deductions dated in the year, except those for rent owed and
 * those on a deleted lease. A reversal keeps its entry's kind and reason with
 * the opposite sign, so it is read too. The caller orders by id and limits.
 */
export function keptDepositFilters(
	ownerId: string,
	page: KeptDepositPage,
): (readonly [column: string, operator: string, value: string])[] {
	return [
		["owner_user_id", "eq", ownerId],
		["kind", "eq", "deduction"],
		["reason", "neq", "unpaid_rent"],
		["leases.lease_status", "neq", "inactive"],
		["entry_date", "gte", page.from],
		["entry_date", "lte", page.to],
		...(page.afterId === null
			? []
			: [["id", "gt", page.afterId] as const]),
	];
}

/**
 * Dollars kept over the rows, to the cent: a deduction is stored negative and
 * its reversal positive. Throws on a row without an amount, so a failed read
 * is never $0.
 */
export function keptDepositTotal(rows: unknown): number {
	const cents = arrayOrEmpty(rows, "kept deposits").reduce<number>(
		(total, entry) => {
			const amount = asRecord(entry)?.["amount"];
			if (typeof amount !== "number") {
				throw new Error("A kept deposit has no amount");
			}
			return total - Math.round(amount * 100);
		},
		0,
	);
	return cents === 0 ? 0 : cents / 100;
}

/**
 * The shared pager (`readAllPagesOrEnd`, `read-all-pages.ts`), which the
 * callers pass in.
 */
export type Pager = typeof readAllPagesOrEnd;

/**
 * Every row of a paged read, in keyset pages on `key` (66.4-22 review cycle
 * 4): offset pages over the name order repeated or skipped a row when a
 * property was renamed, added or deleted between two page reads. The rows
 * come back in `key` order; the caller sorts them for the screen. The first
 * error ends the read with it. A payload that is not an array ends the read
 * with that payload, so the table's own check refuses it. A row without a
 * string `key`, on any page, fails the read: the pages before it never stand
 * in for the whole table. A page out of `key` order fails the read.
 */
async function readEveryRow(
	pager: Pager,
	readPage: (afterId: string | null) => PromiseLike<{
		data: unknown;
		error: unknown;
	}>,
	key: string,
): Promise<{ data: unknown; error: unknown }> {
	try {
		const read = await pager<
			{ id: string; row: unknown },
			{ data: unknown; error: unknown }
		>(async (afterId) => {
			const result = await readPage(afterId);
			if (!result || result.error) {
				return { end: { data: null, error: result?.error } };
			}
			const rows = result.data;
			if (!Array.isArray(rows)) return { end: { data: rows, error: null } };
			const keyed: { id: string; row: unknown }[] = [];
			for (const row of rows) {
				const id = asRecord(row)?.[key];
				if (typeof id !== "string") {
					return {
						end: { data: null, error: new Error(`A row has no ${key}`) },
					};
				}
				keyed.push({ id, row });
			}
			return { rows: keyed };
		}, PROPERTY_PAGE_SIZE);
		if (read.ended) return read.end;
		return { data: read.rows.map(({ row }) => row), error: null };
	} catch (error) {
		return { data: null, error };
	}
}

/**
 * Two property names in the order every property list shows them: numbers
 * by value ("Unit 2" before "Unit 10"), case and accents ignored, in US
 * English whatever the runtime's locale. The pickers (`compareByName`) and
 * the performance rows below both sort with it (66.4-22 review cycle 30: the
 * year-end table compared plain strings, so "Unit 10" came first there).
 */
export function comparePropertyNames(a: string, b: string): number {
	return a.localeCompare(b, "en-US", { numeric: true, sensitivity: "base" });
}

/**
 * Property performance rows in the order the year-end table, the property
 * export and the analytics page list them: by name, then by id. Both the
 * pages (fetchEveryPropertyPerformanceRow) and this module sort with it, so
 * the screen and its export agree row for row.
 */
export function comparePropertyPerformanceRows(a: unknown, b: unknown): number {
	const name = (row: unknown) => {
		const value = asRecord(row)?.["property_name"];
		return typeof value === "string" ? value : "";
	};
	const id = (row: unknown) => {
		const value = asRecord(row)?.["property_id"];
		return typeof value === "string" ? value : "";
	};
	const byName = comparePropertyNames(name(a), name(b));
	if (byName !== 0) return byName;
	// `compareUuids`'s order, inline: this module imports no value.
	const idA = id(a);
	const idB = id(b);
	return idA === idB ? 0 : idA < idB ? -1 : 1;
}

/**
 * Every deleted property id of the owner's, in keyset pages on id: the
 * year-end page reads them the same way (fetchDeletedPropertyIds).
 */
function loadDeletedPropertyIds(
	pager: Pager,
	read: DeletedPropertyReader,
): Promise<{ data: unknown; error: unknown }> {
	return readEveryRow(
		pager,
		(afterId) => read({ afterId, limit: PROPERTY_PAGE_SIZE }),
		"id",
	);
}

/**
 * One keyset page of get_property_performance_analytics (20261208125834):
 * `args` with p_keyset and PROPERTY_PAGE_SIZE rows, and after the first page
 * p_after_property_id. The analytics pages (fetchEveryPropertyPerformanceRow)
 * and the tax-year exports page with it, so both read the same pages.
 */
export function propertyPerformancePageArgs<T extends object>(
	args: T,
	afterId: string | null,
): T & { p_keyset: true; p_limit: number; p_after_property_id?: string } {
	const page = { ...args, p_keyset: true as const, p_limit: PROPERTY_PAGE_SIZE };
	return afterId === null ? page : { ...page, p_after_property_id: afterId };
}

/**
 * Every row of get_property_performance_analytics, in keyset pages on
 * property_id (one row per property), then by name and id, as the year-end
 * page shows it. The By Property table must hold the whole year: the function
 * lists every property (20261110123116), but one request returns at most
 * max-rows of them. The function pages itself (20261208125834): each page
 * is `propertyPerformancePageArgs` of `call`, so a page computes occupancy,
 * expenses and rent received for the properties it returns only
 * (20261212235057: rent was summed for every property on each page).
 */
async function loadEveryPropertyRow(
	pager: Pager,
	rpc: RpcCaller,
	call: RpcCall,
): Promise<{ data: unknown; error: unknown }> {
	const result = await readEveryRow(
		pager,
		(afterId) => rpc(call.name, propertyPerformancePageArgs(call.args, afterId)),
		"property_id",
	);
	return Array.isArray(result.data)
		? { data: [...result.data].sort(comparePropertyPerformanceRows), error: null }
		: result;
}

export const YEAR_END_REPORT_TYPE = "year-end";
/** `/reports/tax-documents`. Its PDF request has always sent `financial`. */
export const TAX_DOCUMENTS_REPORT_TYPE = "financial";

/**
 * The year-end table's columns. No file names a vendor as needing a 1099:
 * that turns on the vendor and on a threshold tax law sets for each year, and
 * TenantFlow records neither. The 1099-NEC section, its Jobs and Status
 * columns and its report type went in 66.2-39.
 */
export const YEAR_END_HEADER = [
	"Section",
	"Item",
	"Amount",
	"Rent Received",
	"Expenses",
	"Net Income",
] as const;

export const TAX_DOCUMENTS_HEADER = [
	"Section",
	"Item",
	"Amount",
	"Share of Expenses (%)",
] as const;

/** Each year-end column's format, in `YEAR_END_HEADER` order. */
export const YEAR_END_FORMATS: readonly ReportCellFormat[] =
	YEAR_END_HEADER.map(
		(column): ReportCellFormat =>
			column === "Amount" ||
			column === "Rent Received" ||
			column === "Expenses" ||
			column === "Net Income"
				? "money"
				: "plain",
	);

/** Each tax-documents column's format, in `TAX_DOCUMENTS_HEADER` order. */
export const TAX_DOCUMENTS_FORMATS: readonly ReportCellFormat[] = [
	"plain",
	"plain",
	"money",
	"percent",
];

/** The raw `data` of each RPC a tax-year report reads (null when not read). */
export interface TaxYearSources {
	/** get_billing_insights as of the year's end (`taxYearEnd`). */
	readonly ledgerAtYearEnd: unknown;
	/** get_billing_insights as of December 31 of the year before. */
	readonly ledgerAtPriorYearEnd: unknown;
	readonly expenseSummary: unknown;
	readonly propertyPerformance: unknown;
	/** The owner's deleted property ids, `[{ id }]`, beside the year's rows. */
	readonly deletedProperties: unknown;
	/** The deposit entries the owner kept in the year, `[{ id, amount }]`. */
	readonly keptDeposits: unknown;
}

type SourceKey = Exclude<
	keyof TaxYearSources,
	"deletedProperties" | "keptDeposits"
>;

const SOURCES_BY_REPORT: Readonly<Record<string, readonly SourceKey[]>> = {
	[YEAR_END_REPORT_TYPE]: [
		"ledgerAtYearEnd",
		"ledgerAtPriorYearEnd",
		"expenseSummary",
		"propertyPerformance",
	],
	[TAX_DOCUMENTS_REPORT_TYPE]: [
		"ledgerAtYearEnd",
		"ledgerAtPriorYearEnd",
		"expenseSummary",
	],
};

/** The report types this module builds, in the order the pages list them. */
export const TAX_YEAR_REPORT_TYPES: readonly string[] = [
	YEAR_END_REPORT_TYPE,
	TAX_DOCUMENTS_REPORT_TYPE,
];

/**
 * The last day a tax year's figures read through: December 31 of a year
 * that has ended, the owner's day (`today`, YYYY-MM-DD) while it runs. Rent
 * received and expenses both stop there, so no report counts a receipt or a
 * cost dated after today (66.4-22 review cycle 34: the running year counted
 * every expense dated through December 31, one recorded ahead included,
 * while its year-to-date figures stopped at today). Every tax-year window,
 * page and file alike, ends on it.
 */
export function taxYearEnd(year: number, today: string): string {
	const december31 = `${year}-12-31`;
	return today < december31 ? today : december31;
}

/** Whether a tax year starts after the owner's day: it has no figures yet. */
export function isFutureTaxYear(year: number, today: string): boolean {
	return today < `${year}-01-01`;
}

/**
 * Every RPC a tax-year report may read, with the arguments its page passes;
 * get_property_performance_analytics is read in keyset pages of them
 * (`propertyPerformancePageArgs`), as the page reads it. `today` is the
 * owner's local day, passed as p_today so the arguments are the page's. Both
 * owner-day RPCs get the year as an explicit range, so neither reads p_today
 * for the period: the page and the file agree because they send the same
 * dates.
 */
function taxYearRpcCalls(
	userId: string,
	year: number,
	today: string,
): Readonly<Record<SourceKey, RpcCall>> {
	return {
		ledgerAtYearEnd: {
			name: "get_billing_insights",
			args: {
				owner_id_param: userId,
				end_date_param: taxYearEnd(year, today),
			},
		},
		ledgerAtPriorYearEnd: {
			name: "get_billing_insights",
			args: { owner_id_param: userId, end_date_param: `${year - 1}-12-31` },
		},
		expenseSummary: {
			name: "get_expense_summary",
			args: {
				p_user_id: userId,
				p_start_date: `${year}-01-01`,
				p_end_date: taxYearEnd(year, today),
				p_today: today,
			},
		},
		// loadEveryPropertyRow reads it in keyset pages of these arguments.
		propertyPerformance: {
			name: "get_property_performance_analytics",
			args: {
				p_user_id: userId,
				p_timeframe: `${year}-01-01..${taxYearEnd(year, today)}`,
				p_today: today,
			},
		},
	};
}

/** The calls one report type makes, in order. */
export function taxYearReportCalls(
	reportType: string,
	userId: string,
	year: number,
	today: string,
): readonly RpcCall[] {
	const calls = taxYearRpcCalls(userId, year, today);
	return (SOURCES_BY_REPORT[reportType] ?? []).map((key) => calls[key]);
}

export type TaxYearLoad =
	| { readonly ok: true; readonly sources: TaxYearSources }
	| { readonly ok: false; readonly rpc: string; readonly error: unknown };

/** The read a failed deleted-property load names, beside the RPCs'. */
const DELETED_PROPERTIES_READ = "properties";
/** The read a failed kept-deposit load names. */
const KEPT_DEPOSITS_READ = "deposit_entries";

/**
 * Call the report's RPCs, and for the year-end report read the owner's
 * deleted property ids with `readDeletedProperties`; for both, read the
 * deposit entries kept in the year with `readKeptDeposits`. Each set is paged by
 * `pager` (the shared `readAllPagesOrEnd`, passed in: this module imports no
 * value, so tsc and Vitest load it beside Deno). Any `error` fails the
 * whole load, naming the read, so a failed read can never be written out as
 * an empty or zeroed report.
 */
export async function loadTaxYearSources(
	rpc: RpcCaller,
	reportType: string,
	userId: string,
	year: number,
	today: string,
	readDeletedProperties: DeletedPropertyReader,
	readKeptDeposits: KeptDepositReader,
	pager: Pager,
): Promise<TaxYearLoad> {
	const keys = SOURCES_BY_REPORT[reportType];
	if (!keys) {
		return {
			ok: false,
			rpc: "",
			error: new Error(`unknown report ${reportType}`),
		};
	}
	const calls = taxYearRpcCalls(userId, year, today);
	const [results, keptDeposits] = await Promise.all([
		Promise.all(
			keys.map((key) =>
				key === "propertyPerformance"
					? loadEveryPropertyRow(pager, rpc, calls[key])
					: rpc(calls[key].name, calls[key].args),
			),
		),
		readEveryRow(
			pager,
			(afterId) =>
				readKeptDeposits({
					afterId,
					limit: PROPERTY_PAGE_SIZE,
					from: `${year}-01-01`,
					to: taxYearEnd(year, today),
				}),
			"id",
		),
	]);
	const data: Record<keyof TaxYearSources, unknown> = {
		ledgerAtYearEnd: null,
		ledgerAtPriorYearEnd: null,
		expenseSummary: null,
		propertyPerformance: null,
		deletedProperties: null,
		keptDeposits: null,
	};
	for (const [index, key] of keys.entries()) {
		const result = results[index];
		if (!result || result.error) {
			return { ok: false, rpc: calls[key].name, error: result?.error };
		}
		data[key] = result.data;
	}
	if (keptDeposits.error) {
		return { ok: false, rpc: KEPT_DEPOSITS_READ, error: keptDeposits.error };
	}
	data.keptDeposits = keptDeposits.data;
	if (keys.includes("propertyPerformance")) {
		const deleted = await loadDeletedPropertyIds(
			pager,
			readDeletedProperties,
		);
		if (deleted.error) {
			return { ok: false, rpc: DELETED_PROPERTIES_READ, error: deleted.error };
		}
		data.deletedProperties = deleted.data;
	}
	return { ok: true, sources: data };
}

/** A plain object, or null for anything else (arrays included). */
function asRecord(value: unknown): Record<string, unknown> | null {
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		return null;
	}
	return Object.fromEntries(Object.entries(value));
}

/**
 * A JSON array, `[]` for null or undefined, and a throw for any other value:
 * the page's `.map` throws there too, so the page shows its error state and
 * the export fails rather than writing a report the page never shows.
 */
function arrayOrEmpty(value: unknown, what: string): readonly unknown[] {
	if (value === null || value === undefined) return [];
	if (!Array.isArray(value)) {
		throw new Error(`Expected a JSON array for ${what}`);
	}
	return value;
}

const ROUND_TO_CENTS = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 2,
	useGrouping: false,
});

/** Dollars rounded to cents as `formatCurrency` rounds them. */
function money(value: number): number {
	return Number(ROUND_TO_CENTS.format(value));
}

/** A share as the page prints it: `toFixed(1)`, which rounds the exact decimal. */
function percentOneDecimal(value: number): number {
	return Number(value.toFixed(1));
}

/**
 * Rent received in the year, as both pages compute it: collectedTotal as of
 * the year's end less as of December 31 of the year before, to the cent. Throws
 * when either is missing (the body before 20261110123114): the pages show
 * their unavailable state there, and the file must not hold a $0 instead.
 */
function rentReceivedInYear(sources: TaxYearSources): number {
	const end = asRecord(sources.ledgerAtYearEnd)?.["collectedTotal"];
	const before = asRecord(sources.ledgerAtPriorYearEnd)?.["collectedTotal"];
	if (typeof end !== "number" || typeof before !== "number") {
		throw new Error("rent ledger totals unavailable");
	}
	return Math.round((end - before) * 100) / 100;
}

function expenseTotal(expenseSummary: unknown): number {
	return Number(asRecord(expenseSummary)?.["total_amount"] ?? 0);
}

function expenseCategories(
	expenseSummary: unknown,
	categoryName: CategoryNamer,
): { category: string; amount: number; percentage: number }[] {
	return arrayOrEmpty(
		asRecord(expenseSummary)?.["categories"],
		"expense categories",
	).map((entry) => {
		const row = asRecord(entry) ?? {};
		return {
			category: categoryName(row["category"]),
			amount: Number(row["amount"] ?? 0),
			percentage: Number(row["percentage"] ?? 0),
		};
	});
}

type Row = readonly ReportCell[];

/** The year-end header's cells for one row, by column name. */
function yearEndRow(
	section: string,
	item: string,
	cells: Partial<Record<(typeof YEAR_END_HEADER)[number], ReportCell>>,
): Row {
	return YEAR_END_HEADER.map((column) => {
		if (column === "Section") return section;
		if (column === "Item") return item;
		return cells[column] ?? null;
	});
}

function yearEndRows(
	sources: TaxYearSources,
	year: number,
	today: string,
	categoryName: CategoryNamer,
): Row[] {
	const received = rentReceivedInYear(sources);
	const kept = keptDepositTotal(sources.keptDeposits);
	const operating = expenseTotal(sources.expenseSummary);
	// Each row must state the calendar year (20261110123116); the body before
	// it echoes p_timeframe and returns 0 as every property's revenue.
	const taxYearWindow = `${year}-01-01/${taxYearEnd(year, today)}`;
	const deleted = new Set(
		arrayOrEmpty(sources.deletedProperties, "deleted properties").map(
			(entry) => String(asRecord(entry)?.["id"] ?? ""),
		),
	);
	const byProperty = arrayOrEmpty(
		sources.propertyPerformance,
		"property performance",
	).map((entry) => {
		const row = asRecord(entry) ?? {};
		if (row["timeframe"] !== taxYearWindow) {
			throw new Error("property rent received unavailable");
		}
		return {
			name: propertyReportName(
				String(row["property_name"] ?? ""),
				deleted.has(String(row["property_id"] ?? "")) ? "inactive" : "active",
			),
			received: Number(row["total_revenue"] ?? 0),
			expenses: Number(row["total_expenses"] ?? 0),
			net: Number(row["net_income"] ?? 0),
		};
	});
	const categories = expenseCategories(sources.expenseSummary, categoryName)
		.map(({ category, amount }) => ({ category, amount }))
		.sort((a, b) => b.amount - a.amount);
	return [
		yearEndRow("Summary", "Rent Received", { Amount: money(received) }),
		yearEndRow("Summary", DEPOSITS_KEPT_LABEL, { Amount: money(kept) }),
		yearEndRow("Summary", "Operating Expenses", { Amount: money(operating) }),
		yearEndRow("Summary", "Net Income", {
			Amount: money(Math.round((received + kept - operating) * 100) / 100),
		}),
		...byProperty.map((p) =>
			yearEndRow("By Property", p.name, {
				"Rent Received": money(p.received),
				Expenses: money(p.expenses),
				"Net Income": money(p.net),
			}),
		),
		...categories.map((c) =>
			yearEndRow(EXPENSES_BY_CATEGORY_SECTION, c.category, {
				Amount: money(c.amount),
			}),
		),
		...(kept !== 0 && byProperty.length > 0
			? [yearEndRow("Note", DEPOSITS_KEPT_NOTE, {})]
			: []),
	];
}

function taxDocumentRows(
	sources: TaxYearSources,
	categoryName: CategoryNamer,
): Row[] {
	const income = rentReceivedInYear(sources);
	const kept = keptDepositTotal(sources.keptDeposits);
	const expenses = expenseTotal(sources.expenseSummary);
	return [
		["Summary", "Rent Received", money(income), null],
		["Summary", DEPOSITS_KEPT_LABEL, money(kept), null],
		["Summary", "Operating Expenses", money(expenses), null],
		[
			"Summary",
			"Net Income",
			money(Math.round((income + kept - expenses) * 100) / 100),
			null,
		],
		...expenseCategories(sources.expenseSummary, categoryName).map(
			(c): Row => [
				EXPENSES_BY_CATEGORY_SECTION,
				// The category's label ("Mortgage interest"), never its slug.
				c.category,
				money(c.amount),
				percentOneDecimal(c.percentage),
			],
		),
		["Note", DEDUCTIBILITY_NOTE, null, null],
	];
}

/** A table whose every row takes its columns' formats. */
function columnTable(
	header: readonly string[],
	formats: readonly ReportCellFormat[],
	rows: readonly Row[],
): FinancialAnalyticsTable {
	return { header, rows, formats: rows.map(() => formats) };
}

export interface TaxYearReport {
	readonly title: string;
	readonly table: FinancialAnalyticsTable;
}

/**
 * The report's title and table. Throws on a report type this module lacks.
 * `categoryName` labels each expense category slug (`expenseCategoryLabel`).
 */
export function buildTaxYearReport(
	reportType: string,
	sources: TaxYearSources,
	year: number,
	categoryName: CategoryNamer,
	today: string,
): TaxYearReport {
	if (reportType === YEAR_END_REPORT_TYPE) {
		return {
			title: `Year-End Report ${year}`,
			table: columnTable(
				YEAR_END_HEADER,
				YEAR_END_FORMATS,
				yearEndRows(sources, year, today, categoryName),
			),
		};
	}
	if (reportType === TAX_DOCUMENTS_REPORT_TYPE) {
		return {
			title: `Tax Documents ${year}`,
			table: columnTable(
				TAX_DOCUMENTS_HEADER,
				TAX_DOCUMENTS_FORMATS,
				taxDocumentRows(sources, categoryName),
			),
		};
	}
	throw new Error(`unknown report ${reportType}`);
}

/** The download name both functions give the report (no extension). */
export function taxYearReportFilename(
	reportType: string,
	year: number,
): string {
	if (reportType === TAX_DOCUMENTS_REPORT_TYPE) return `tax-documents-${year}`;
	return `year-end-${year}`;
}
