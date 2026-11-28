/**
 * Lease Template Builder - Dynamic Lease Agreement Generator
 *
 * This client component provides an interactive lease template builder
 * with clause selection, state-specific rules, and PDF generation.
 */

"use client";

import { addMonths, startOfMonth, subDays } from "date-fns";
import { BookOpen, FileText, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { formatLocalYmd } from "#lib/formatters/date";
import { handleMutationError } from "#lib/mutation-error-handler";
import { createClient } from "#lib/supabase/client";
import {
	createDefaultContext,
	getDefaultSelections,
	type LeaseTemplateContext,
	type LeaseTemplateSelections,
	leaseTemplateSchema,
	renderLeaseHtmlBody,
	stateNames,
} from "#lib/templates/lease-template";
import { ApiErrorCode, createApiErrorFromResponse } from "#lib/utils/api-error";
import type { USState } from "#types/lease-generator.types";
import { ClauseSelector } from "./clause-selector";
import {
	ConfigurationPanel,
	type LeaseBuilderInputs,
} from "./configuration-panel";
import { PdfPreviewPanel } from "./pdf-preview-panel";
// Import extracted components
import { PreviewPanel } from "./preview-panel";
import { StateRuleSummary } from "./state-rule-summary";

const ALL_US_STATES: USState[] = [
	"AL",
	"AK",
	"AZ",
	"AR",
	"CA",
	"CO",
	"CT",
	"DE",
	"FL",
	"GA",
	"HI",
	"ID",
	"IL",
	"IN",
	"IA",
	"KS",
	"KY",
	"LA",
	"ME",
	"MD",
	"MA",
	"MI",
	"MN",
	"MS",
	"MO",
	"MT",
	"NE",
	"NV",
	"NH",
	"NJ",
	"NM",
	"NY",
	"NC",
	"ND",
	"OH",
	"OK",
	"OR",
	"PA",
	"RI",
	"SC",
	"SD",
	"TN",
	"TX",
	"UT",
	"VT",
	"VA",
	"WA",
	"WV",
	"WI",
	"WY",
	"DC",
];

const stateSelectOptions = ALL_US_STATES.map((code) => ({
	value: code,
	label: stateNames[code] ?? code,
}));

const defaultState: USState = "CA";

function dollarsToCents(value: string) {
	const numeric = Number(value.replace(/[^0-9.]/g, ""));
	if (Number.isNaN(numeric)) return 0;
	return Math.round(numeric * 100);
}

export function LeaseTemplateBuilder() {
	const [state, setState] = useState<USState>(defaultState);
	const [includeStateDisclosures, setIncludeStateDisclosures] = useState(true);
	const [includeFederalDisclosures, setIncludeFederalDisclosures] =
		useState(true);
	const [selectedClauses, setSelectedClauses] = useState<string[]>(
		() =>
			getDefaultSelections(leaseTemplateSchema, defaultState).selectedClauses,
	);
	const [pdfPreview, setPdfPreview] = useState<string | null>(null);
	const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

	// Sample terms from today, never a fixed past year: a 12-month lease from
	// the first of next month (QA 2026-11-28 L-24, decision D16). The sample
	// addresses are placeholders in the default state, CA: switching the
	// default state would change the state notes and recommended clauses the
	// preview prints, so it stays.
	const [builderInputs, setBuilderInputs] = useState<LeaseBuilderInputs>(() => {
		const start = startOfMonth(addMonths(new Date(), 1));
		return {
			ownerName: "Property Management LLC",
			ownerAddress: "456 Business Ave, Suite 400, Anytown, CA 90001",
			tenantNames: "John Doe; Jane Doe",
			propertyAddress: "123 Main St, Anytown, CA 90001",
			rent_amount: "3500",
			security_deposit: "3500",
			rentDueDay: "1",
			leasestart_date: formatLocalYmd(start),
			leaseEndDate: formatLocalYmd(subDays(addMonths(start, 12), 1)),
			late_fee_amount: "100",
			gracePeriodDays: "5",
		};
	});

	const context: LeaseTemplateContext = (() => {
		return createDefaultContext({
			ownerName: builderInputs.ownerName,
			ownerAddress: builderInputs.ownerAddress,
			tenantNames: builderInputs.tenantNames,
			propertyAddress: builderInputs.propertyAddress,
			propertyState: state,
			rent_amountCents: dollarsToCents(builderInputs.rent_amount),
			security_depositCents: dollarsToCents(builderInputs.security_deposit),
			rentDueDay: Number(builderInputs.rentDueDay) || 1,
			leasestart_dateISO: builderInputs.leasestart_date,
			leaseEndDateISO: builderInputs.leaseEndDate,
			late_fee_amountCents: dollarsToCents(builderInputs.late_fee_amount),
			gracePeriodDays: Number(builderInputs.gracePeriodDays) || 0,
		});
	})();

	const selections: LeaseTemplateSelections = {
		state,
		selectedClauses,
		includeFederalDisclosures,
		includeStateDisclosures,
	};

	const previewHtml = (() => {
		return renderLeaseHtmlBody(leaseTemplateSchema, selections, context);
	})();

	const recommendedClauses = (() => {
		return new Set(
			leaseTemplateSchema.stateRules[state]?.recommendedClauses ?? [],
		);
	})();

	const toggleClause = (clauseId: string) => {
		setSelectedClauses((prev) =>
			prev.includes(clauseId)
				? prev.filter((id) => id !== clauseId)
				: [...prev, clauseId],
		);
	};

	const handlePreviewPdf = async () => {
		setIsGeneratingPdf(true);
		try {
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
				body: JSON.stringify({
					html: previewHtml,
					filename: "lease-preview.pdf",
				}),
			});

			if (!response.ok) {
				throw createApiErrorFromResponse(
					response,
					ApiErrorCode.PDF_GENERATION_FAILED,
				);
			}

			const blob = await response.blob();
			const blobUrl = URL.createObjectURL(blob);
			setPdfPreview(blobUrl);
			toast.success("PDF preview generated");
		} catch (error) {
			handleMutationError(error, "Generate PDF preview");
		} finally {
			setIsGeneratingPdf(false);
		}
	};

	return (
		<div className="space-y-6">
			<Card>
				<CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
					<div>
						<CardTitle className="flex items-center gap-2">
							<FileText className="hidden size-5 text-primary sm:block" />
							Dynamic Lease Builder
						</CardTitle>
						<CardDescription>
							Choose clauses, review state rules, and preview the generated
							lease before downloading the PDF.
						</CardDescription>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<Select
							value={state}
							onValueChange={(value) => setState(value as USState)}
						>
							<SelectTrigger
								className="w-40"
								aria-label={`${stateNames[state] ?? state} (state)`}
							>
								<SelectValue placeholder="Select state" />
							</SelectTrigger>
							<SelectContent className="max-h-72">
								{stateSelectOptions.map((option) => (
									<SelectItem key={option.value} value={option.value}>
										{option.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								setSelectedClauses(
									getDefaultSelections(leaseTemplateSchema, state)
										.selectedClauses,
								);
								toast.success("Restored default clause selection");
							}}
						>
							<RefreshCw className="mr-1 size-4" /> Reset Clauses
						</Button>
					</div>
				</CardHeader>
				{/* The builder's panels are cards inside this card: below sm its
				    content pads 12px, not 24, so the cards' own padding leaves their
				    text room (at 320 a clause title, Maintenance Responsibilities,
				    ran 17.42px past an 82px column, and the preview's heading
				    15.14px past 138px; 66.2-39 fix round 4, Part 8e). */}
				<CardContent className="px-3 sm:px-6">
					<div className="grid grid-cols-1 gap-6 lg:grid-cols-[20rem_1fr]">
						<aside className="space-y-6">
							<ConfigurationPanel
								builderInputs={builderInputs}
								onChange={setBuilderInputs}
								includeStateDisclosures={includeStateDisclosures}
								onToggleStateDisclosures={() =>
									setIncludeStateDisclosures((prev) => !prev)
								}
								includeFederalDisclosures={includeFederalDisclosures}
								onToggleFederalDisclosures={() =>
									setIncludeFederalDisclosures((prev) => !prev)
								}
							/>

							<StateRuleSummary state={state} />
						</aside>
						<div className="space-y-6">
							<ClauseSelector
								selectedClauses={selectedClauses}
								onToggleClause={toggleClause}
								recommendedClauses={recommendedClauses}
								state={state}
							/>

							<PreviewPanel html={previewHtml} />

							<PdfPreviewPanel
								isGenerating={isGeneratingPdf}
								dataUrl={pdfPreview}
								onGenerate={handlePreviewPdf}
							/>
						</div>
					</div>
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<BookOpen className="size-5 text-primary" /> Legal Glossary
					</CardTitle>
					<CardDescription>
						Hover over clauses to see plain-language explanations of legal
						terminology.
					</CardDescription>
				</CardHeader>
				<CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
					{Object.entries(leaseTemplateSchema.glossary).map(
						([term, definition]) => (
							<div
								key={term}
								className="rounded-lg border bg-muted/30 p-4 text-sm"
							>
								<p className="font-medium text-foreground">{term}</p>
								<p className="mb-0 text-muted-foreground">{definition}</p>
							</div>
						),
					)}
				</CardContent>
			</Card>
		</div>
	);
}
