"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FileText, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
/**
 * Lease Creation Wizard
 * Unified multi-step wizard for creating lease agreements
 */
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { ZodType } from "zod";
import { Button } from "#components/ui/button";
import { Card, CardContent } from "#components/ui/card";
import { mutationKeys } from "#hooks/api/mutation-keys";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { useUnsavedChangesWarning } from "#hooks/use-unsaved-changes";
import { assertNever } from "#lib/assert-never";
import { omitUndefined } from "#lib/db-insert";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatUnitName } from "#lib/formatters/unit-label";
import { handleMutationError } from "#lib/mutation-error-handler";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type {
	LeaseDetailsStepData,
	SelectionStepData,
	TermsStepData,
	WizardStep,
} from "#lib/validation/lease-wizard.schemas";
import {
	leaseDetailsStepSchema,
	selectionStepSchema,
	termsStepSchema,
	usStateSchema,
} from "#lib/validation/lease-wizard.schemas";
import { DetailsStep } from "./details-step";
import {
	LeaseCreationWizardHeader,
	WIZARD_STEPS,
} from "./lease-creation-wizard-header";
import { ReviewStep } from "./review-step";
import { SelectionStep } from "./selection-step";
import { type DurationPreset, TermsStep } from "./terms-step";
import { mapStepErrors } from "./wizard-step-errors";

interface LeaseCreationWizardProps {
	onSuccess?: (leaseId: string) => void;
}

export function LeaseCreationWizard({ onSuccess }: LeaseCreationWizardProps) {
	const router = useRouter();
	const searchParams = useSearchParams();
	const queryClient = useQueryClient();
	const [currentStep, setCurrentStep] = useState<WizardStep>("selection");
	// FORMFIX-04: seed the selection from preselection query params carried over
	// from the add-tenant flow (?tenant=&property=&unit=) so a property/unit
	// chosen there is not dropped — the tenant↔unit association is completed here.
	const [selectionData, setSelectionData] = useState<
		Partial<SelectionStepData>
	>(() => {
		const seed: Partial<SelectionStepData> = {};
		const property = searchParams.get("property");
		const unit = searchParams.get("unit");
		const tenant = searchParams.get("tenant");
		if (property) seed.property_id = property;
		if (unit) seed.unit_id = unit;
		if (tenant) seed.primary_tenant_id = tenant;
		return seed;
	});
	const [termsData, setTermsData] = useState<Partial<TermsStepData>>({
		payment_day: 1,
		grace_period_days: 3,
		// Labeled "Optional, defaults to $0" — seed it so an untouched deposit
		// passes step validation and the required-field check on submit.
		security_deposit: 0,
		late_fee_amount: 0,
	});
	const [selectedDuration, setSelectedDuration] =
		useState<DurationPreset>(null);
	// Prefill only the rent from the unit. The deposit keeps its $0 default
	// (D5, B-06): copying the rent into it contradicted the field's
	// "defaults to $0" hint.
	const handleUnitSelected = (
		rentAmount: number | null,
		options?: { onlyIfEmpty: boolean },
	) => {
		if (rentAmount && rentAmount > 0) {
			setTermsData((prev) =>
				options?.onlyIfEmpty && prev.rent_amount !== undefined
					? prev
					: { ...prev, rent_amount: rentAmount },
			);
		}
	};
	const [detailsData, setDetailsData] = useState<Partial<LeaseDetailsStepData>>(
		{
			pets_allowed: false,
			utilities_included: [],
			tenant_responsible_utilities: [],
			property_built_before_1978: false,
		},
	);

	// The lease is governed by the property's state until the owner picks
	// another; it used to open on Texas for every property.
	const { data: propertyState } = useQuery({
		...propertyQueries.selectOptions(),
		select: (options) =>
			options.find((option) => option.id === selectionData.property_id)?.state,
	});
	const parsedState = usStateSchema.safeParse(
		propertyState?.trim().toUpperCase(),
	);
	const details: Partial<LeaseDetailsStepData> = {
		...detailsData,
		governing_state:
			detailsData.governing_state ??
			(parsedState.success ? parsedState.data : "TX"),
	};

	// Fetch entity names for review step
	const { data: propertyData } = useQuery(
		propertyQueries.nameById(selectionData.property_id),
	);
	const { data: unitData } = useQuery(
		unitQueries.nameById(selectionData.unit_id),
	);
	const { data: tenantData } = useQuery(
		tenantQueries.nameById(selectionData.primary_tenant_id),
	);

	const createLeaseMutation = useMutation({
		mutationKey: mutationKeys.leases.create,
		mutationFn: async () => {
			const supabase = createClient();
			const user = await getCachedUser();
			const ownerId = requireOwnerUserId(user?.id);

			// property_id is wizard-only UI state -- the leases table tracks
			// the relationship via unit_id (a unit belongs to one property).
			// Strip it from the insert payload before sending to PostgREST.
			const { property_id: _wizardPropertyId, ...selection } = selectionData;
			// Each step's data is `Partial<StepData>` while the wizard collects
			// fields. By submit time, every required column has been validated
			// (`selectionStepSchema`, `termsStepSchema`, `leaseDetailsStepSchema`
			// all passed in `validateStep` before the submit button enabled),
			// so the assertion of `required-fields-present` is sound. Narrow the
			// types explicitly here so the insert call typechecks under the
			// generated `Database['public']['Tables']['leases']['Insert']`
			// constraint without dropping back to `unknown`.
			const requiredCheck = {
				unit_id: selection.unit_id,
				primary_tenant_id: selection.primary_tenant_id,
				start_date: termsData.start_date,
				rent_amount: termsData.rent_amount,
				security_deposit: termsData.security_deposit,
				payment_day: termsData.payment_day,
			};
			for (const [k, v] of Object.entries(requiredCheck)) {
				if (v === undefined || v === null) {
					throw new DiagnosticError(`Lease draft missing required field: ${k}`);
				}
			}
			const insertPayload = omitUndefined({
				...selection,
				...termsData,
				...details,
				// B-06: an unset occupancy limit is saved as null. Omitting it let the
				// column default (2) fill in, so the lease showed a limit the owner
				// never chose while the review step said "Not specified".
				max_occupants: detailsData.max_occupants ?? null,
				owner_user_id: ownerId,
				lease_status: "draft",
				rent_currency: "USD",
				// Narrow each required column explicitly -- `omitUndefined<T>`
				// can't lift `field?: T | undefined` to `field: T` since the
				// type system can't observe the runtime checks above.
				unit_id: requiredCheck.unit_id as string,
				primary_tenant_id: requiredCheck.primary_tenant_id as string,
				start_date: requiredCheck.start_date as string,
				// QA 2026-11-29 F36: null is a month-to-month lease (no end date);
				// the terms step's schema already required a date for a fixed term.
				end_date: termsData.end_date ?? null,
				rent_amount: requiredCheck.rent_amount as number,
				security_deposit: requiredCheck.security_deposit as number,
				payment_day: requiredCheck.payment_day as number,
			});
			const { data, error } = await supabase
				.from("leases")
				.insert(insertPayload)
				.select("id")
				.single();
			if (error) handlePostgrestError(error, "leases");
			return data;
		},
		onSuccess: (data) => {
			toast.success("Lease draft created successfully");
			if (onSuccess) {
				onSuccess(data.id);
			} else {
				router.push(`/leases/${data.id}`);
			}
		},
		onError: (error) => {
			handleMutationError(error, "Create lease");
		},
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: tenantQueries.lists() });
			queryClient.invalidateQueries({ queryKey: leaseQueries.lists() });
			queryClient.invalidateQueries({ queryKey: leaseQueries.expiring() });
			queryClient.invalidateQueries({ queryKey: unitQueries.all() });
			queryClient.invalidateQueries({ queryKey: ownerDashboardKeys.all });
		},
	});
	// Off once the draft is saved, while the wizard waits for the lease page
	// to open (UX-6).
	useUnsavedChangesWarning(
		currentStep !== "selection" && !createLeaseMutation.isSuccess,
	);

	// FORM-09: per-field validation messages for the current step, surfaced when
	// the user tries to advance with invalid input (the Next/Create buttons stay
	// enabled so the click can run validation and render the errors).
	const [stepErrors, setStepErrors] = useState<Partial<Record<string, string>>>(
		{},
	);

	const validateCurrentStep = () => {
		switch (currentStep) {
			case "selection":
				return selectionStepSchema.safeParse(selectionData);
			case "terms":
				return termsStepSchema.safeParse(termsData);
			case "details":
				return leaseDetailsStepSchema.safeParse(details);
			case "review":
				return null;
			default:
				return assertNever(currentStep, "validateCurrentStep");
		}
	};

	const currentStepIndex = WIZARD_STEPS.findIndex(
		(s) => s.value === currentStep,
	);
	const isFirstStep = currentStepIndex === 0;
	const isLastStep = currentStepIndex === WIZARD_STEPS.length - 1;

	// B-05: errors from a failed advance used to stay up until the next advance,
	// even after the field was filled. While a step shows errors, re-check it on
	// every edit so each message clears as soon as its field is valid.
	const refreshStepErrors = (schema: ZodType, data: unknown) => {
		if (Object.keys(stepErrors).length === 0) return;
		const result = schema.safeParse(data);
		setStepErrors(result.success ? {} : mapStepErrors(result.error));
	};
	const handleSelectionChange = (data: Partial<SelectionStepData>) => {
		setSelectionData(data);
		// Another property may be in another state.
		if (data.property_id !== selectionData.property_id) {
			setDetailsData(({ governing_state: _previous, ...rest }) => rest);
		}
		refreshStepErrors(selectionStepSchema, data);
	};
	const handleTermsChange = (data: Partial<TermsStepData>) => {
		setTermsData(data);
		refreshStepErrors(termsStepSchema, data);
	};
	const handleDetailsChange = (data: Partial<LeaseDetailsStepData>) => {
		setDetailsData(data);
		refreshStepErrors(leaseDetailsStepSchema, data);
	};

	const wizardRef = useRef<HTMLDivElement>(null);

	// QA 2026-11-29 F28: a step change swapped the form under the page's
	// scroll position, so the next step opened mid-form. When the wizard's top
	// has scrolled away, bring it back (its scroll margin clears the sticky
	// header), as a route change would.
	const advanceTo = (step: WizardStep) => {
		setStepErrors({});
		setCurrentStep(step);
		const wizard = wizardRef.current;
		if (!wizard) return;
		const clearance = Number.parseFloat(
			getComputedStyle(wizard).scrollMarginTop,
		);
		if (wizard.getBoundingClientRect().top < (clearance || 0)) {
			wizard.scrollIntoView({ block: "start" });
		}
	};

	const goToNextStep = () => {
		if (isLastStep) return;
		const result = validateCurrentStep();
		if (result && !result.success) {
			setStepErrors(mapStepErrors(result.error));
			return;
		}
		const nextStep = WIZARD_STEPS[currentStepIndex + 1];
		if (nextStep) advanceTo(nextStep.value);
	};

	const goToPreviousStep = () => {
		if (!isFirstStep) {
			const prevStep = WIZARD_STEPS[currentStepIndex - 1];
			if (prevStep) advanceTo(prevStep.value);
		}
	};

	const handleSubmit = () => {
		if (isLastStep) {
			createLeaseMutation.mutate();
		} else {
			goToNextStep();
		}
	};

	const combinedData = {
		...selectionData,
		...termsData,
		...details,
	};

	return (
		<div
			ref={wizardRef}
			className="w-full max-w-4xl mx-auto space-y-8 scroll-mt-20"
		>
			<LeaseCreationWizardHeader
				currentStep={currentStep}
				onStepChange={advanceTo}
			/>

			{/* The v4 Card pads itself (py-6): a v3 pt-6 here doubled the top. */}
			<Card>
				<CardContent>
					<div className="min-h-100">
						{currentStep === "selection" && (
							<SelectionStep
								data={selectionData}
								onChange={handleSelectionChange}
								onUnitSelected={handleUnitSelected}
								errors={stepErrors}
							/>
						)}
						{currentStep === "terms" && (
							<TermsStep
								data={termsData}
								onChange={handleTermsChange}
								selectedDuration={selectedDuration}
								onDurationChange={setSelectedDuration}
								errors={stepErrors}
							/>
						)}
						{currentStep === "details" && (
							<DetailsStep
								data={details}
								onChange={handleDetailsChange}
								errors={stepErrors}
							/>
						)}
						{currentStep === "review" && (
							<ReviewStep
								data={combinedData}
								propertyName={propertyData?.name}
								unitNumber={formatUnitName(unitData?.unit_number)}
								tenantName={
									tenantData
										? `${tenantData.first_name} ${tenantData.last_name}`
										: undefined
								}
							/>
						)}
					</div>
				</CardContent>
			</Card>

			{/* The step controls wrap: at 320px Previous and Create Draft Lease
			    (180.45px, which buttons never shrink) did not fit one line, and
			    the page scrolled sideways to 341px. The forward control keeps the
			    right edge on its own line (66.2-39 fix round 4, Part 8e). */}
			<div className="flex flex-wrap items-center gap-2">
				{!isFirstStep && (
					<Button
						type="button"
						variant="outline"
						onClick={goToPreviousStep}
						disabled={createLeaseMutation.isPending}
					>
						<ChevronLeft className="mr-2 h-4 w-4" />
						Previous
					</Button>
				)}

				{!isLastStep ? (
					<Button
						type="button"
						className="ml-auto"
						onClick={goToNextStep}
						disabled={createLeaseMutation.isPending}
					>
						Next
						<ChevronRight className="ml-2 h-4 w-4" />
					</Button>
				) : (
					<Button
						type="button"
						className="ml-auto"
						onClick={handleSubmit}
						disabled={createLeaseMutation.isPending}
					>
						{createLeaseMutation.isPending ? (
							<>
								<Loader2 className="mr-2 h-4 w-4 animate-spin" />
								Creating...
							</>
						) : (
							<>
								<FileText className="mr-2 h-4 w-4" />
								Create Draft Lease
							</>
						)}
					</Button>
				)}
			</div>
		</div>
	);
}
