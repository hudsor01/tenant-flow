/**
 * Report Mutation Hooks
 * Edge Function helpers and download/export mutation hooks for reports.
 *
 * Split from use-reports.ts to keep each file under 300 lines.
 * Query hooks remain in use-reports.ts.
 *
 * React 19 + TanStack Query v5 patterns
 */

import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
	handleMutationError,
	PAYWALL_BILLING_TOAST,
	userFacingErrorMessage,
} from "#lib/mutation-error-handler";
import { downloadBlob } from "#lib/reports/download-blob";
import { createClient } from "#lib/supabase/client";
import { ApiErrorCode, createApiErrorFromResponse } from "#lib/utils/api-error";
import {
	PaywallError,
	type ReportExportFormat,
	reportMutations,
} from "./query-keys/report-keys";

/**
 * Report download mutation error handler. When the Edge Function returned 402,
 * surface an "Upgrade" toast CTA that navigates to /billing/plans?source=...
 * so the Stripe checkout keeps the source attribution for admin analytics
 * (REQ-45-00 / REQ-46-03). Any other error goes to `handleMutationError`,
 * which toasts the sanitized copy (`userFacingErrorMessage`), never the
 * browser's network text or an HTTP status line.
 */
function handleReportMutationError(err: unknown, action: string): void {
	if (err instanceof PaywallError) {
		// The plan includes the export and the subscription is not active: the
		// action is Billing Settings, not a plan to upgrade to.
		const billing = err.reason === "subscription_inactive";
		toast.error(billing ? PAYWALL_BILLING_TOAST.title : "Upgrade required", {
			description: userFacingErrorMessage(err),
			action: {
				label: billing ? PAYWALL_BILLING_TOAST.action : "See plans",
				onClick: () => {
					window.location.assign(err.upgradeUrl);
				},
			},
		});
		return;
	}
	handleMutationError(err, action);
}

/**
 * Call the generate-pdf Edge Function with pre-built HTML content (Mode 2)
 * and resolve the rendered PDF. The caller decides what happens to it: the
 * late-notice dialog downloads it or saves it to the vault.
 */
export async function fetchPdfFromHtml(
	html: string,
	filename: string,
): Promise<Blob> {
	const supabase = createClient();
	const {
		data: { session },
	} = await supabase.auth.getSession();
	if (!session?.access_token) throw new Error("Not authenticated");

	const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const response = await fetch(`${baseUrl}/functions/v1/generate-pdf`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${session.access_token}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ html, filename }),
	});

	if (!response.ok) {
		throw createApiErrorFromResponse(
			response,
			ApiErrorCode.PDF_GENERATION_FAILED,
		);
	}

	return response.blob();
}

/**
 * Call the generate-pdf Edge Function with pre-built HTML content.
 * Use this when the component already has the data.
 * Triggers a browser file download on success.
 */
export async function callGeneratePdfFromHtml(
	html: string,
	filename: string,
): Promise<void> {
	downloadBlob(await fetchPdfFromHtml(html, filename), filename);
}

/** The label each export format carries in the UI and its toasts. */
export const EXPORT_FORMAT_LABELS: Readonly<
	Record<ReportExportFormat, string>
> = { xlsx: "Excel", pdf: "PDF", csv: "CSV" };

/**
 * Mutation hook for the /analytics/financial export. The variable is the
 * format; the file is built by the export-report Edge Function. A free-tier
 * 402 surfaces as the reports Upgrade toast (`handleReportMutationError`).
 */
export function useExportFinancialAnalytics() {
	return useMutation({
		...reportMutations.exportFinancialAnalytics(),
		onSuccess: (_result, format) =>
			toast.success(`Exported ${EXPORT_FORMAT_LABELS[format]}`),
		onError: (err, format) =>
			handleReportMutationError(err, `Export ${EXPORT_FORMAT_LABELS[format]}`),
	});
}

/**
 * Mutation hook to download year-end summary as PDF.
 * Calls generate-pdf Edge Function.
 */
export function useDownloadYearEndPdf() {
	return useMutation({
		...reportMutations.downloadYearEndPdf(),
		onSuccess: () => toast.success("Year-end report downloaded"),
		onError: (err) => handleReportMutationError(err, "Download year-end PDF"),
	});
}

/**
 * Mutation hook to download tax documents as PDF.
 * Calls generate-pdf Edge Function.
 */
export function useDownloadTaxDocumentPdf() {
	return useMutation({
		...reportMutations.downloadTaxDocumentPdf(),
		onSuccess: () => toast.success("Tax documents downloaded"),
		onError: (err) =>
			handleReportMutationError(err, "Download tax documents PDF"),
	});
}
