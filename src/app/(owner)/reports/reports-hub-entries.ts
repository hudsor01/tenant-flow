/**
 * The `/reports` hub directory — 9 entries in 2 groups (D-31).
 *
 * Route-colocated typed data module, mirroring the shape of
 * `generate/components/report-types.ts`. This is NOT a barrel file (ZT-2): it
 * declares its own data and re-exports nothing.
 *
 * D-29 FULL SEPARATION: `/reports` holds financial statements and exports
 * ONLY. There is no Analytics group and no Analytics tile — every chart lives
 * under `/analytics`, which is a peer section this phase does not touch.
 *
 * D-30: tiles carry NO figures. The only data on the hub index is the summary
 * strip, so no entry has a `value` or `trend` field.
 */

import type { LucideIcon } from "lucide-react";
import {
	Building2,
	CalendarRange,
	ClipboardList,
	Download,
	FileSpreadsheet,
	FileText,
	Receipt,
	TableProperties,
	TrendingUp,
} from "lucide-react";
import { PREMIUM_REPORT_SLUGS } from "#lib/reports/premium-report-slugs";

export type ReportsHubGroupId = "statements" | "exports";

export interface ReportsHubEntry {
	id: string;
	group: ReportsHubGroupId;
	title: string;
	href: string;
	icon: LucideIcon;
	description: string;
	/**
	 * The `reportType` this entry's CTA sends to the export edge functions, or
	 * `null` when the CTA reaches no edge call at all. Drives the `Growth`
	 * badge via `hasGrowthBadge` — never a client-side gate.
	 */
	gatedReportType: string | null;
}

export interface ReportsHubGroup {
	id: ReportsHubGroupId;
	headingId: string;
	title: string;
	description: string;
}

/** Statements first, then Exports: what happened, then give me the file. */
export const REPORTS_HUB_GROUPS: readonly ReportsHubGroup[] = [
	{
		id: "statements",
		headingId: "reports-statements",
		title: "Statements",
		description: "Accounting views of your portfolio for a period you choose.",
	},
	{
		id: "exports",
		headingId: "reports-exports",
		title: "Exports",
		description:
			"Produce a file to hand to your accountant, lender, or partner.",
	},
];

export const REPORTS_HUB_ENTRIES: readonly ReportsHubEntry[] = [
	{
		id: "income-statement",
		group: "statements",
		title: "Income Statement",
		href: "/reports/income-statement",
		icon: FileText,
		description: "What came in, what went out, and what's left for a period.",
		gatedReportType: null,
	},
	{
		id: "cash-flow",
		group: "statements",
		title: "Cash Flow",
		href: "/reports/cash-flow",
		icon: TrendingUp,
		// Not "month over month, with running balances": the page renders ONE
		// period. Its opening and closing balances are the rent ledger's cash
		// the day before and on the last day of that period, not a running
		// month-by-month series.
		description: "Where cash came from and where it went, for a period.",
		gatedReportType: null,
	},
	{
		id: "balance-sheet",
		group: "statements",
		title: "Balance Sheet",
		href: "/reports/balance-sheet",
		icon: Building2,
		description: "A point-in-time snapshot of assets, liabilities, and equity.",
		gatedReportType: null,
	},
	{
		// 66.5 D-07/S4: the one entry outside /reports/. The page is a core
		// sidebar item (a daily task); this tile serves owners who look under
		// Reports. Its exports are client-side, so it reaches no gated edge call.
		id: "rent-roll",
		group: "statements",
		title: "Rent Roll",
		href: "/rent-roll",
		icon: TableProperties,
		description:
			"Who owes what for each unit, month by month, from your rent ledger.",
		gatedReportType: null,
	},
	{
		id: "expenses",
		group: "statements",
		title: "Expense Report",
		href: "/reports/expenses",
		icon: Receipt,
		description: "Every expense, by category and property.",
		gatedReportType: null,
	},
	{
		id: "tax-documents",
		group: "statements",
		title: "Tax Documents",
		href: "/reports/tax-documents",
		icon: FileSpreadsheet,
		description: "Rent received and expenses by category for a tax year.",
		gatedReportType: "financial",
	},
	{
		// Its exports are built in the browser, so it reaches no gated edge call.
		id: "schedule-e",
		group: "statements",
		title: "Schedule E",
		href: "/reports/schedule-e",
		icon: ClipboardList,
		description:
			"Rent and expenses for each property, on the lines of the IRS form.",
		gatedReportType: null,
	},
	{
		id: "generate",
		group: "exports",
		title: "Generate Reports",
		href: "/reports/generate",
		icon: Download,
		description: "Build a PDF or Excel report from a date range.",
		gatedReportType: null,
	},
	{
		id: "year-end",
		group: "exports",
		title: "Year-End",
		href: "/reports/year-end",
		icon: CalendarRange,
		description: "Rent received, expenses and net income for a tax year.",
		gatedReportType: "year-end",
	},
];

/**
 * DERIVED, never hardcoded: an entry is badged only when its CTA provably
 * reaches a gated `reportType` (56-UI-SPEC Tier Gate Contract). Deriving it
 * means a change to the edge functions' gated set cannot leave a stale badge
 * making a false claim about what Growth unlocks.
 */
export function hasGrowthBadge(entry: ReportsHubEntry): boolean {
	return (
		entry.gatedReportType !== null &&
		PREMIUM_REPORT_SLUGS.has(entry.gatedReportType)
	);
}
