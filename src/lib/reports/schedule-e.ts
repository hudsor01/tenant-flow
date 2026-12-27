/**
 * A tax year's rent and expenses laid out on the lines of Schedule E (Form
 * 1040), Part I: one column per property, as the form asks for them.
 *
 * Checked 2026-12-26 against the printed 2025 and 2026 forms
 * (irs.gov/pub/irs-prior/f1040se--2025.pdf, irs.gov/pub/irs-pdf/f1040se.pdf).
 * Re-check each December: 2026 split line 13, and a later form may move more.
 *
 * This only places what the owner recorded. TenantFlow does not decide what is
 * deductible and has no depreciation figure, so line 18 is never filled in and
 * the totals say they leave it out.
 */
import { type CsvCell, csvNumber, toCsv } from "#lib/reports/csv";
import type { ReportData, ReportSection } from "#lib/reports/report-data";
import { formatCurrency } from "#lib/utils/currency";
import type { ScheduleESummary } from "#types/reports";
import type { ExpenseCategory } from "../../../supabase/functions/_shared/expense-categories";
import { DEDUCTIBILITY_NOTE } from "../../../supabase/functions/_shared/tax-year-reports";

/** The first form with line 13 split into 13a (vehicle loan) and 13b (other). */
const FIRST_YEAR_WITH_LINE_13B = 2026;

const DEPRECIATION_LINE = "18";

/** The last month people are still filing for the year before (April). */
const LAST_FILING_MONTH = 4;

/** Last year through April, while its return is due; this year after that. */
export function defaultTaxYear(today: string): number {
	const [year = 0, month = 0] = today.split("-").map(Number);
	return month <= LAST_FILING_MONTH ? year - 1 : year;
}

interface ExpenseLine {
	line: string;
	label: string;
	/** The category it holds; null for depreciation, which has none. */
	category: ExpenseCategory | null;
}

/** The form's expense lines for a year, in its order. */
function scheduleEExpenseLines(year: number): readonly ExpenseLine[] {
	return [
		{ line: "5", label: "Advertising", category: "advertising" },
		{ line: "6", label: "Auto and travel", category: "travel" },
		{
			line: "7",
			label: "Cleaning and maintenance",
			category: "cleaning_maintenance",
		},
		{ line: "8", label: "Commissions", category: "commissions" },
		{ line: "9", label: "Insurance", category: "insurance" },
		{
			line: "10",
			label: "Legal and other professional fees",
			category: "legal_professional",
		},
		{ line: "11", label: "Management fees", category: "management_fees" },
		{
			line: "12",
			label: "Mortgage interest paid to banks, etc.",
			category: "mortgage_interest",
		},
		{
			line: year >= FIRST_YEAR_WITH_LINE_13B ? "13b" : "13",
			label: "Other interest",
			category: "other_interest",
		},
		{ line: "14", label: "Repairs", category: "repairs" },
		{ line: "15", label: "Supplies", category: "supplies" },
		{ line: "16", label: "Taxes", category: "property_tax" },
		{ line: "17", label: "Utilities", category: "utilities" },
		{
			line: DEPRECIATION_LINE,
			label: "Depreciation expense or depletion",
			category: null,
		},
		{ line: "19", label: "Other: HOA fees", category: "hoa" },
		{ line: "19", label: "Other", category: "other" },
	];
}

export interface ScheduleERow {
	key: string;
	line: string;
	label: string;
	/** One amount per property, in order; null when TenantFlow has no figure. */
	amounts: readonly (number | null)[];
	total: number | null;
	emphasis: boolean;
}

const sum = (values: readonly number[]) =>
	values.reduce((cents, value) => cents + Math.round(value * 100), 0) / 100;

/** Every line of the report, from rents received to the difference. */
export function scheduleERows(summary: ScheduleESummary): ScheduleERow[] {
	const { properties } = summary;
	const row = (
		key: string,
		line: string,
		label: string,
		amounts: readonly number[],
		emphasis = false,
	): ScheduleERow => ({
		key,
		line,
		label,
		amounts,
		total: sum(amounts),
		emphasis,
	});
	const expenses = properties.map((property) =>
		sum(Object.values(property.expenses)),
	);
	return [
		row(
			"rent",
			"3",
			"Rents received",
			properties.map((property) => property.rentReceived),
			true,
		),
		...scheduleEExpenseLines(summary.year).map(
			({ line, label, category }): ScheduleERow =>
				category === null
					? {
							key: "depreciation",
							line,
							label,
							amounts: properties.map(() => null),
							total: null,
							emphasis: false,
						}
					: row(
							category,
							line,
							label,
							properties.map((property) => property.expenses[category] ?? 0),
						),
		),
		row("total", "20", "Total expenses, before depreciation", expenses, true),
		row(
			"net",
			"21",
			"Rents less expenses, before depreciation",
			properties.map((property, index) =>
				sum([property.rentReceived, -(expenses[index] ?? 0)]),
			),
			true,
		),
	];
}

/** What the owner or their tax preparer has to know to use the figures. */
export function scheduleENotes(year: number): string[] {
	return [
		DEDUCTIBILITY_NOTE,
		"Depreciation (line 18) isn't included. Your tax preparer works it out from what you paid for each property.",
		...(year >= FIRST_YEAR_WITH_LINE_13B
			? [
					"Interest on a vehicle loan goes on line 13a. If you recorded any as other interest, move it there from line 13b.",
				]
			: []),
		"Rents received are the payments in your rent ledger, on the day you received them. Deposit money you kept for cleaning, damage or other reasons isn't included and may count as income.",
	];
}

/** Why the downloads are off, or null when the year has figures. */
export function scheduleEUnavailableReason(
	summary: ScheduleESummary,
): string | null {
	return summary.properties.length === 0
		? `No rent received or expenses recorded for ${summary.year}.`
		: null;
}

const NOT_TRACKED = "Not included";

/** An amount as the page and the PDF print it. */
export const scheduleEAmount = (amount: number | null) =>
	amount === null ? NOT_TRACKED : formatCurrency(amount);

export function buildScheduleECsv(summary: ScheduleESummary): string {
	const cell = (amount: number | null): CsvCell =>
		amount === null ? NOT_TRACKED : csvNumber(amount, 2);
	return toCsv(
		[
			"Line",
			"Description",
			...summary.properties.map((property) => property.name),
			"Total",
		],
		[
			[
				"1a",
				"Physical address",
				...summary.properties.map((property) => property.address),
				"",
			],
			...scheduleERows(summary).map((row): CsvCell[] => [
				row.line,
				row.label,
				...row.amounts.map(cell),
				cell(row.total),
			]),
		],
	);
}

/** The form has three property columns, A to C, on each copy. */
const COLUMNS = ["A", "B", "C"] as const;

/** The PDF: the totals, then one section per copy of the form. */
export function buildScheduleEReport(
	summary: ScheduleESummary,
	generatedAt: string,
): ReportData {
	const rows = scheduleERows(summary);
	const sections: ReportSection[] = [
		{
			heading: "All properties",
			table: {
				headers: ["Line", "Description", "Total"],
				rows: rows.map((row) => [
					row.line,
					row.label,
					scheduleEAmount(row.total),
				]),
				emptyText: null,
			},
			paragraphs: scheduleENotes(summary.year),
		},
	];
	const { properties } = summary;
	for (let start = 0; start < properties.length; start += COLUMNS.length) {
		const group = properties.slice(start, start + COLUMNS.length);
		sections.push({
			newPage: true,
			heading:
				group.length === 1
					? `Property ${start + 1}`
					: `Properties ${start + 1} to ${start + group.length}`,
			table: {
				headers: [
					"Line",
					"Description",
					...group.map(
						(property, index) => `${COLUMNS[index]}: ${property.name}`,
					),
				],
				rows: [
					[
						"1a",
						"Physical address",
						...group.map((property) => property.address),
					],
					...rows.map((row) => [
						row.line,
						row.label,
						...row.amounts
							.slice(start, start + COLUMNS.length)
							.map(scheduleEAmount),
					]),
				],
				emptyText: null,
			},
		});
	}
	return {
		title: "Schedule E Report",
		subtitle: `Tax year ${summary.year}`,
		generatedAt,
		periodStart: `${summary.year}-01-01`,
		periodEnd: `${summary.year}-12-31`,
		sections,
	};
}
