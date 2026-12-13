import type { QueryClient } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import {
	Building2,
	FileSpreadsheet,
	FileText,
	TrendingUp,
	Wrench,
} from "lucide-react";
import { EXPIRING_LEASE_WINDOW_DAYS } from "#hooks/api/query-keys/lease-keys";
import { formatLocalYmd } from "#lib/formatters/date";
import { downloadBlob } from "#lib/reports/download-blob";
import { generateExcelBlob } from "#lib/reports/generate-excel";
import { generatePdfBlob } from "#lib/reports/generate-pdf";
import { buildReportData, reportTaxYear } from "#lib/reports/report-data";

export type ReportFormat = "pdf" | "excel";
export type ReportType =
	| "executive-monthly"
	| "financial-performance"
	| "property-portfolio"
	| "lease-portfolio"
	| "maintenance-operations"
	| "tax-preparation";

export interface ReportCard {
	id: ReportType;
	title: string;
	description: string;
	icon: LucideIcon;
	formats: ReportFormat[];
	category: "executive" | "financial" | "operations";
	/**
	 * Set when the page's Report Period does not apply to the report, with the
	 * reason its card shows. `to-date`: its RPCs take no dates, so it is as of
	 * today, and the file is named and headed to date. `tax-year`: it covers
	 * the calendar year of the period's end (today), the tax year, and the file
	 * is named and headed by that year. Neither is named or headed with the
	 * period.
	 */
	coverage?: { kind: "to-date" | "tax-year"; reason: string };
}

export const reportCards: ReportCard[] = [
	{
		id: "executive-monthly",
		title: "Executive Monthly Report",
		description:
			"Comprehensive monthly summary for leadership with key metrics and trends",
		icon: FileText,
		formats: ["pdf", "excel"],
		category: "executive",
	},
	{
		id: "financial-performance",
		title: "Financial Performance",
		description:
			"Rent and fees charged, expenses, net income and cash flow for the period, with the charges by type and the expenses by category",
		icon: TrendingUp,
		formats: ["pdf", "excel"],
		category: "financial",
	},
	{
		id: "property-portfolio",
		title: "Property Portfolio",
		description:
			"Each property's rent received, expenses and net income for the period, with occupancy today",
		icon: Building2,
		formats: ["pdf", "excel"],
		category: "operations",
	},
	{
		id: "lease-portfolio",
		title: "Lease Portfolio",
		description: `Tenants, active leases and leases ending within ${EXPIRING_LEASE_WINDOW_DAYS} days`,
		icon: FileText,
		formats: ["pdf", "excel"],
		category: "financial",
		coverage: {
			kind: "to-date",
			reason:
				"Covers your leases as of today; the report period doesn't apply.",
		},
	},
	{
		id: "maintenance-operations",
		title: "Maintenance Operations",
		description:
			"Requests by status and priority, resolution time, and spend by month and vendor",
		icon: Wrench,
		formats: ["pdf", "excel"],
		category: "operations",
		coverage: {
			kind: "to-date",
			reason: "Covers every request to date; the report period doesn't apply.",
		},
	},
	{
		id: "tax-preparation",
		title: "Tax Preparation",
		description:
			"Rent received, expenses and net income for the tax year, by property (Excel only)",
		icon: FileSpreadsheet,
		formats: ["excel"],
		category: "financial",
		coverage: {
			kind: "tax-year",
			reason:
				"Covers this calendar year, the tax year; the report period doesn't apply.",
		},
	},
];

// Client-side report generation. Pulls data via the existing
// reportAnalyticsQueries factories using `queryClient.query()` (cache-
// aware), shapes into a generic `ReportData` payload, renders to PDF
// (jspdf + jspdf-autotable) or XLSX (sheetjs), and triggers an immediate
// browser download. No backend or Edge Function dependency — runs entirely
// in the user's tab against authenticated PostgREST RPCs.
export const reportsClient = {
	generateReport: async (
		reportType: ReportType,
		// Auth derives via `getCachedUser()` inside the per-RPC fetchers
		// `buildReportData` consumes — `user_id` deliberately omitted here.
		// Callers should still gate on auth as a UX check before invoking.
		params: {
			start_date: string;
			end_date: string;
			format: ReportFormat;
		},
		queryClient: QueryClient,
	): Promise<void> => {
		const data = await buildReportData(
			reportType,
			queryClient,
			params.start_date,
			params.end_date,
		);

		// Stamped with the owner's local date and time, like the period and the
		// file's "Generated" line (66.3.1): a UTC stamp read a day ahead after
		// 18:00 CST.
		const now = new Date();
		const pad = (n: number) => String(n).padStart(2, "0");
		const stamp = `${formatLocalYmd(now)}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
		// Named by what the file covers: to date, the tax year, or the period.
		const coverage = reportCards.find((card) => card.id === reportType)
			?.coverage?.kind;
		const covered =
			coverage === "to-date"
				? `to_${params.end_date}`
				: coverage === "tax-year"
					? String(reportTaxYear(params.end_date))
					: `${params.start_date}_${params.end_date}`;
		const baseFilename = `${reportType}_${covered}_${stamp}`;

		if (params.format === "pdf") {
			const blob = generatePdfBlob(data);
			downloadBlob(blob, `${baseFilename}.pdf`);
		} else {
			const blob = generateExcelBlob(data);
			downloadBlob(blob, `${baseFilename}.xlsx`);
		}
	},
};
