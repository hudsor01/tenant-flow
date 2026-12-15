/**
 * The rent roll as CSV and as the PDF writer's ReportData (66.5 UI-SPEC S3).
 * Pure: the page downloads the results.
 *
 * - D-08: both reflect exactly the month on screen, vacant, untracked and
 *   subtotal rows included, in the table's order and status words (UI-08).
 * - D-02, D-04, Pitfall 3: an untracked lease's ledger figures are the TEXT
 *   "Not tracked", never 0 or 0.00 (a zero would read as "nothing owed").
 *   Lease rent is a reference figure, printed for tracked and untracked
 *   leases alike and never added to a total.
 * - T-66.5-73: no total is computed here. Each subtotal and the All
 *   properties figures are the ones SQL summed; with no tracked lease under
 *   them they are null, and neither file prints a money total (UI-11).
 * - UI-13: the PDF is the portrait writer's, one section per property, then
 *   All properties. Month balance is CSV-only.
 * - T-66.5-71: text cells go through `toCsv`, which neutralizes a leading
 *   formula trigger (a tenant named `=HYPERLINK(...)`).
 */
import type {
	RentRoll,
	RentRollProperty,
	RentRollRow,
} from "#hooks/api/query-keys/rent-roll-keys";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { formatUnitName } from "#lib/formatters/unit-label";
import { type CsvCell, csvNumber, toCsv } from "#lib/reports/csv";
import type { ReportData, ReportSection } from "#lib/reports/report-data";
import { formatCurrency } from "#lib/utils/currency";
import { rentRollMonthEnd, rentRollMonthLabel } from "./rent-roll-month";
import {
	deriveRentRollRowStatus,
	RENT_ROLL_STATUS_LABELS,
	type RentRollRowStatus,
	rentRollTenantName,
} from "./rent-roll-row-status";

const NOT_TRACKED = RENT_ROLL_STATUS_LABELS.not_tracked;
const TOTAL = "Total";
const ALL_PROPERTIES = "All properties";

const CSV_HEADER = [
	"Property",
	"Unit",
	"Tenant",
	"Lease rent",
	"Charged",
	"Received",
	"Month balance",
	"Earlier balance",
	"Total owed",
	"Days late",
	"Status",
] as const;

const PDF_HEADERS = [
	"Unit",
	"Tenant",
	"Lease rent",
	"Charged",
	"Received",
	"Earlier balance",
	"Total owed",
	"Days late",
];

/** `rent-roll-2026-12.csv` for the month `2026-12`. */
export function rentRollFilename(month: string, ext: "csv" | "pdf"): string {
	return `rent-roll-${month}.${ext}`;
}

// ─── CSV ────────────────────────────────────────────────────────────────────

/** A ledger figure: dollars with 2 decimals, or the text Not tracked. */
function csvFigure(value: number | null): CsvCell {
	return value === null ? NOT_TRACKED : csvNumber(value, 2);
}

function csvRow(property: RentRollProperty, row: RentRollRow): CsvCell[] {
	const status = deriveRentRollRowStatus(row);
	const unit = formatUnitName(row.unitNumber);
	if (status.kind === "vacant") {
		return [
			property.propertyName,
			unit,
			"",
			"",
			"",
			"",
			"",
			"",
			"",
			"",
			RENT_ROLL_STATUS_LABELS.vacant,
		];
	}
	return [
		property.propertyName,
		unit,
		rentRollTenantName(row),
		row.rentAmount === null ? "" : csvNumber(row.rentAmount, 2),
		csvFigure(row.charged),
		csvFigure(row.received),
		csvFigure(row.monthBalance),
		csvFigure(row.earlierBalance),
		csvFigure(row.totalOwed),
		status.kind === "late" ? csvNumber(status.daysLate, 0) : "",
		RENT_ROLL_STATUS_LABELS[status.kind],
	];
}

/** A Total line from figures SQL summed: Unit, Tenant and Lease rent empty. */
function csvTotalRow(
	label: string,
	figures: RentRollProperty["subtotal"] | RentRoll["totals"],
): CsvCell[] {
	return [
		label,
		"",
		"",
		"",
		csvFigure(figures.charged),
		csvFigure(figures.received),
		csvFigure(figures.monthBalance),
		csvFigure(figures.earlierBalance),
		csvFigure(figures.totalOwed),
		"",
		TOTAL,
	];
}

export function buildRentRollCsv(roll: RentRoll): string {
	const rows: CsvCell[][] = [
		...roll.properties.flatMap((property) => [
			...property.rows.map((row) => csvRow(property, row)),
			...(property.subtotal.trackedLeases >= 1
				? [csvTotalRow(property.propertyName, property.subtotal)]
				: []),
		]),
		...(roll.totals.trackedLeases >= 1
			? [csvTotalRow(ALL_PROPERTIES, roll.totals)]
			: []),
	];
	return toCsv(CSV_HEADER, rows);
}

// ─── PDF ────────────────────────────────────────────────────────────────────

/** A ledger figure as the page prints it, or the text Not tracked. */
function pdfFigure(value: number | null): string {
	return value === null ? NOT_TRACKED : formatCurrency(value);
}

/** The Days late cell in the UI-08 words: "3 days late", "Paid", ... */
function pdfStatus(status: RentRollRowStatus): string {
	return status.kind === "late"
		? `${formatCount(status.daysLate, "day")} late`
		: RENT_ROLL_STATUS_LABELS[status.kind];
}

function pdfRow(row: RentRollRow): string[] {
	const status = deriveRentRollRowStatus(row);
	const unit = formatUnitName(row.unitNumber);
	if (status.kind === "vacant") {
		return [unit, RENT_ROLL_STATUS_LABELS.vacant, "", "", "", "", "", ""];
	}
	return [
		unit,
		rentRollTenantName(row),
		row.rentAmount === null ? "" : formatCurrency(row.rentAmount),
		pdfFigure(row.charged),
		pdfFigure(row.received),
		pdfFigure(row.earlierBalance),
		pdfFigure(row.totalOwed),
		pdfStatus(status),
	];
}

function propertySection(property: RentRollProperty): ReportSection {
	const { subtotal } = property;
	const rows = [
		...property.rows.map(pdfRow),
		...(subtotal.trackedLeases >= 1
			? [
					[
						TOTAL,
						"",
						"",
						pdfFigure(subtotal.charged),
						pdfFigure(subtotal.received),
						pdfFigure(subtotal.earlierBalance),
						pdfFigure(subtotal.totalOwed),
						"",
					],
				]
			: []),
	];
	const section: ReportSection = {
		heading: property.propertyName,
		table: { headers: PDF_HEADERS, rows, emptyText: "No units." },
	};
	// exactOptionalPropertyTypes: the key is left out, never undefined.
	if (subtotal.untrackedLeases > 0) {
		section.note = `${formatCount(subtotal.untrackedLeases, "lease")} not tracked, left out of the total.`;
	}
	return section;
}

function allPropertiesSection(roll: RentRoll, monthLabel: string) {
	const { totals } = roll;
	const money =
		totals.trackedLeases >= 1
			? [
					{ label: "Charged", value: pdfFigure(totals.charged) },
					{ label: "Received", value: pdfFigure(totals.received) },
					{ label: "Earlier balance", value: pdfFigure(totals.earlierBalance) },
					{ label: "Total owed", value: pdfFigure(totals.totalOwed) },
				]
			: [];
	return {
		heading: ALL_PROPERTIES,
		rows: [
			...money,
			{ label: "Late leases", value: totals.lateLeases },
			{ label: "Leases not tracked", value: totals.untrackedLeases },
		],
		paragraphs: [
			`Charged and Received cover charges due in ${monthLabel} and the payments recorded against them. Lease rent is each lease's monthly rent, shown for reference and never added to a total.`,
		],
	} satisfies ReportSection;
}

/** `today` is the owner's day the roll's balances were computed for. */
export function buildRentRollReport(roll: RentRoll, today: string): ReportData {
	const month = roll.month.slice(0, 7);
	const monthLabel = rentRollMonthLabel(month);
	return {
		title: "Rent Roll",
		subtitle: `${monthLabel} · Balances as of ${formatDate(today)}`,
		generatedAt: new Date().toISOString(),
		periodStart: `${month}-01`,
		periodEnd: rentRollMonthEnd(month),
		sections: [
			...roll.properties.map(propertySection),
			allPropertiesSection(roll, monthLabel),
		],
	};
}
