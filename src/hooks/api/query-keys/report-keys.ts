import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { formatLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { downloadBlob } from "#lib/reports/download-blob";
import { jsonArrayOrEmpty } from "#lib/rpc-shape";
import { sameSitePath } from "#lib/safe-url";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { ApiErrorCode, createApiErrorFromResponse } from "#lib/utils/api-error";
import type { RevenueData } from "#types/reports";
import { FINANCIAL_ANALYTICS_REPORT_TYPE } from "../../../../supabase/functions/_shared/financial-analytics-report";
import {
	TAX_DOCUMENTS_REPORT_TYPE,
	taxYearReportFilename,
	YEAR_END_REPORT_TYPE,
} from "../../../../supabase/functions/_shared/tax-year-reports";
import {
	TIER_GATE_REFUSAL_REASONS,
	type TierGateRefusalReason,
} from "../../../../supabase/functions/_shared/tier-gate-decision";
import { mutationKeys } from "../mutation-keys";

export const reportKeys = {
	all: ["reports"] as const,
	/** Every monthly scheduled-rent series (`revenue`), for invalidation. */
	revenues: () => [...reportKeys.all, "revenue"] as const,
	revenue: (months: number, today: string) =>
		[...reportKeys.revenues(), "monthly", months, today] as const,
	/** Every occupancy report (`occupancyMetrics`), for invalidation. */
	occupancyReports: () =>
		[...reportKeys.all, "analytics", "occupancy"] as const,
	occupancyMetrics: (today: string) =>
		[...reportKeys.occupancyReports(), today] as const,
	/** Every financial report (`financial`), for invalidation. */
	financialReports: () => [...reportKeys.all, "financial"] as const,
	financial: (
		start_date: string | undefined,
		end_date: string | undefined,
		today: string,
	) => [...reportKeys.financialReports(), start_date, end_date, today] as const,
	/** Every property report (`properties`), for invalidation. */
	propertyReports: () => [...reportKeys.all, "properties"] as const,
	properties: (
		start_date: string | undefined,
		end_date: string | undefined,
		today: string,
	) => [...reportKeys.propertyReports(), start_date, end_date, today] as const,
	tenants: (
		start_date: string | undefined,
		end_date: string | undefined,
		today: string,
	) => [...reportKeys.all, "tenants", start_date, end_date, today] as const,
	/** Every maintenance report (`maintenance`), for invalidation. */
	maintenanceReports: () => [...reportKeys.all, "maintenance"] as const,
	maintenance: (
		start_date: string | undefined,
		end_date: string | undefined,
		today: string,
	) =>
		[...reportKeys.maintenanceReports(), start_date, end_date, today] as const,
	/** Every year-end summary (`yearEnd`), for invalidation. */
	yearEndReports: () => [...reportKeys.all, "year-end"] as const,
	yearEnd: (year: number, today: string) =>
		[...reportKeys.yearEndReports(), year, today] as const,
	/** Under `yearEndReports()`: whatever changes one changes the other. */
	scheduleE: (year: number, today: string) =>
		[...reportKeys.yearEndReports(), "schedule-e", year, today] as const,
};

export const reportQueries = {
	monthlyRevenue: (months: number, today: string) =>
		queryOptions({
			queryKey: reportKeys.revenue(months, today),
			queryFn: async (): Promise<RevenueData[]> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) return [];
				// Each month's scheduled rent, all the executive report prints. Its
				// expenses and profit (a join with get_expense_summary's
				// monthly_totals) were read by no report and went in 66.2-39.
				const { data, error } = await supabase.rpc(
					"get_revenue_trends_optimized",
					{ p_user_id: user.id, p_months: months, p_today: today },
				);
				if (error) handlePostgrestError(error, "scheduled rent");
				return jsonArrayOrEmpty<Record<string, unknown>>(data).map(
					(row): RevenueData => ({
						month: String(row.month ?? ""),
						revenue: Number(row.revenue ?? 0),
					}),
				);
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),
};

/**
 * Thrown when a tier gate returns 402: an expected refusal, so it opens no
 * Sentry issue. Caller mutations detect this via
 * `instanceof PaywallError` to surface an upgrade CTA instead of a generic
 * error toast. `reason` is the gate's (`_shared/tier-gate-decision.ts`):
 * `subscription_inactive` is an owner whose plan includes the feature while
 * the subscription is not active, whom the toast sends to Billing Settings,
 * not to upgrade. `null` when the 402 names none (the e-sign quota's, or an
 * older function's).
 *
 * `upgradeUrl` comes from the 402 body and the toast navigates to it, so it is
 * kept only as a path on this site (the gate sends "/billing/plans?source=…"
 * or "/settings?tab=billing"); anything else becomes the plans page.
 */
export class PaywallError extends ExpectedRefusalError {
	readonly upgradeUrl: string;
	readonly feature: string;
	readonly reason: TierGateRefusalReason | null;
	constructor(
		message: string,
		upgradeUrl: string,
		feature: string,
		reason: TierGateRefusalReason | null = null,
	) {
		super(message);
		this.name = "PaywallError";
		this.upgradeUrl = sameSitePath(upgradeUrl, "/billing/plans");
		this.feature = feature;
		this.reason = reason;
	}
}

/** A 402 body's `reason`, if it is one the tier gate writes. */
export function paywallReason(raw: unknown): TierGateRefusalReason | null {
	return TIER_GATE_REFUSAL_REASONS.find((reason) => reason === raw) ?? null;
}

async function parsePaywallResponse(
	response: Response,
	defaultFeature: string,
): Promise<PaywallError> {
	try {
		const body = (await response.json()) as {
			error?: string;
			upgrade_url?: string;
			upgrade_required?: boolean;
			reason?: unknown;
		};
		const url =
			typeof body.upgrade_url === "string"
				? body.upgrade_url
				: `/billing/plans?source=${defaultFeature}_gate`;
		const msg =
			typeof body.error === "string"
				? body.error
				: "This feature requires a Growth or Max subscription.";
		return new PaywallError(
			msg,
			url,
			defaultFeature,
			paywallReason(body.reason),
		);
	} catch {
		return new PaywallError(
			"This feature requires a Growth or Max subscription.",
			`/billing/plans?source=${defaultFeature}_gate`,
			defaultFeature,
		);
	}
}

/** The file formats `export-report` writes. */
export type ReportExportFormat = "csv" | "xlsx" | "pdf";

/**
 * Download one export from the `export-report` Edge Function, a GET whose
 * query string (`type`, `format`, `today`) is all the function reads; it
 * builds the file on the server. `today` is the owner's local day, which the
 * function validates (else it uses the UTC day) and prints in the file name
 * and the PDF header. A 402 is its tier gate and becomes a PaywallError.
 *
 * `getUser()` (via `getCachedUser`) decides whether anyone is signed in; the
 * session is read only for its Bearer token. The browser cannot read the
 * response's Content-Disposition (it is not a CORS-safelisted header and the
 * function does not expose it), so the download is named here
 * `<type>-<the owner's day>.<format>`, the name the function gives a
 * financial-analytics export.
 */
async function callExportEdgeFunction(
	reportType: string,
	format: ReportExportFormat,
): Promise<void> {
	const user = await getCachedUser();
	if (!user) throw new Error("You need to be signed in to export a report.");
	const supabase = createClient();
	const {
		data: { session },
	} = await supabase.auth.getSession();
	const token = session?.access_token;
	if (!token) throw new Error("You need to be signed in to export a report.");

	const today = formatLocalYmd(new Date());
	const params = new URLSearchParams({ type: reportType, format, today });
	const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const response = await fetch(
		`${baseUrl}/functions/v1/export-report?${params.toString()}`,
		{ headers: { Authorization: `Bearer ${token}` } },
	);

	if (response.status === 402) {
		throw await parsePaywallResponse(response, "reports");
	}
	if (!response.ok) {
		throw createApiErrorFromResponse(
			response,
			ApiErrorCode.FINANCIAL_EXPORT_FAILED,
		);
	}

	downloadBlob(await response.blob(), `${reportType}-${today}.${format}`);
}

async function callGeneratePdfEdgeFunction(
	reportType: string,
	year: number,
): Promise<void> {
	const supabase = createClient();
	const {
		data: { session },
	} = await supabase.auth.getSession();
	if (!session?.access_token) throw new Error("Not authenticated");

	const filename = `${taxYearReportFilename(reportType, year)}.pdf`;
	const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const response = await fetch(`${baseUrl}/functions/v1/generate-pdf`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${session.access_token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			reportType,
			year,
			filename,
			// The owner's local day for the report header (else the UTC day).
			today: formatLocalYmd(new Date()),
		}),
	});

	if (response.status === 402) {
		throw await parsePaywallResponse(response, "reports");
	}
	if (!response.ok) {
		throw createApiErrorFromResponse(
			response,
			ApiErrorCode.PDF_GENERATION_FAILED,
		);
	}

	downloadBlob(await response.blob(), filename);
}

export const reportMutations = {
	/** The /analytics/financial export: the page's figures, built server-side. */
	exportFinancialAnalytics: () =>
		mutationOptions({
			mutationKey: mutationKeys.reports.exportFinancialAnalytics,
			mutationFn: async (format: ReportExportFormat): Promise<void> => {
				await callExportEdgeFunction(FINANCIAL_ANALYTICS_REPORT_TYPE, format);
			},
		}),

	downloadYearEndPdf: () =>
		mutationOptions({
			mutationKey: mutationKeys.reports.downloadYearEndPdf,
			mutationFn: async (year: number): Promise<void> => {
				await callGeneratePdfEdgeFunction(YEAR_END_REPORT_TYPE, year);
			},
		}),

	downloadTaxDocumentPdf: () =>
		mutationOptions({
			mutationKey: mutationKeys.reports.downloadTaxDocumentPdf,
			mutationFn: async (year: number): Promise<void> => {
				await callGeneratePdfEdgeFunction(TAX_DOCUMENTS_REPORT_TYPE, year);
			},
		}),
};
