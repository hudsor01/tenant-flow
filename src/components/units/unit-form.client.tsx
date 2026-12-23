"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import {
	useCreateUnitMutation,
	useUpdateUnitMutation,
} from "#hooks/api/use-unit";
import { useCurrentUser } from "#hooks/use-current-user";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	handleConflictError,
	isConflictError,
} from "#lib/utils/optimistic-locking";
import { isValidUUID } from "#lib/validation/common";
import { optionalNumber } from "#lib/validation/units";
import type { Unit } from "#types/core";
import { UnitFormFields } from "./unit-form-fields";
import { unitFormOptions } from "./unit-form-options";

interface UnitFormProps {
	mode: "create" | "edit";
	unit?: Unit;
	id?: string; // For edit mode - will fetch unit if provided
	/**
	 * The `?property=` the route was opened with (the property detail's Add and
	 * Edit unit links). Create preselects it, and the full page returns to that
	 * property after a save. Ignored unless it is a UUID.
	 */
	propertyId?: string | undefined;
	onSuccess?: () => void;
}

/**
 * Where the full page goes after a save (C-02): back to the property detail it
 * was opened from, else the units list, /units (QA 2026-11-29 F21: it went to
 * /properties/units, a second list of the same units, now a redirect). A
 * modal passes `onSuccess` instead and closes in place.
 */
function unitFormReturnPath(propertyId: string | null): string {
	return propertyId ? `/properties/${propertyId}` : "/units";
}

/** Long enough to read the result and reach for the next step. */
const CREATED_TOAST_DURATION_MS = 10_000;

/**
 * Unit Form Component
 *
 * Consolidated form for creating and editing units.
 * Follows the same pattern as PropertyForm, LeaseForm, and MaintenanceForm.
 */
export function UnitForm({
	mode,
	unit: unitProp,
	id,
	propertyId,
	onSuccess,
}: UnitFormProps) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { isLoading: isAuthLoading } = useCurrentUser();
	const { data: propertiesResponse } = useQuery(
		propertyQueries.list({ limit: 100 }),
	);
	const properties = propertiesResponse?.data;
	const createUnitMutation = useCreateUnitMutation();
	const updateUnitMutation = useUpdateUnitMutation();
	const logger = createLogger({ component: "UnitForm" });
	const openedFromProperty =
		propertyId && isValidUUID(propertyId) ? propertyId : null;

	// Fetch unit if id provided (for client-side edit mode)
	// Only fetch if we don't have a unit prop and we're in edit mode
	const shouldFetch = mode === "edit" && !!id && !unitProp;
	const unitQuery = useQuery({
		...unitQueries.detail(shouldFetch ? id! : ""),
		enabled: shouldFetch,
	});
	// Keyed by the unit, and the app keeps previous data (keepPreviousData):
	// another unit's values never fill this unit's form.
	const fetchedUnit = unitQuery.isPlaceholderData ? undefined : unitQuery.data;

	// Use provided unit or fetched unit
	const unit = unitProp || fetchedUnit;

	// Sync server-fetched unit into TanStack Query cache (edit mode only)
	useEffect(() => {
		if (mode === "edit" && unit) {
			queryClient.setQueryData(unitQueries.detail(unit.id).queryKey, unit);
		}
	}, [mode, unit, unit?.id, queryClient]);

	// The create's one success toast (UX-8): a vacant unit's next step is its
	// lease, so the toast opens the lease wizard on this unit. The wizard lists
	// vacant units only, so a unit saved as Maintenance gets the plain toast.
	const announceCreated = (created: Unit) => {
		if (created.status !== "available") {
			toast.success("Unit created successfully");
			return;
		}
		const params = new URLSearchParams({
			property: created.property_id,
			unit: created.id,
		});
		toast.success("Unit created successfully", {
			description: "Next, add a lease for this unit.",
			duration: CREATED_TOAST_DURATION_MS,
			action: {
				label: "Add a lease",
				onClick: () => router.push(`/leases/new?${params.toString()}`),
			},
		});
	};

	const form = useAppForm({
		...unitFormOptions,
		defaultValues: {
			property_id: unit?.property_id ?? openedFromProperty ?? "",
			unit_number: unit?.unit_number ?? "",
			bedrooms: unit ? (unit.bedrooms?.toString() ?? "") : "1",
			bathrooms: unit ? (unit.bathrooms?.toString() ?? "") : "1",
			square_feet: unit?.square_feet?.toString() ?? "",
			rent_amount: unit?.rent_amount?.toString() ?? "",
			status: (unit?.status ?? "available") as
				| "available"
				| "occupied"
				| "maintenance"
				| "reserved",
		},
		onSubmit: async ({ value }) => {
			try {
				// The field validators (unitFormFieldSchemas, in UnitFormFields) have
				// already passed, so every number below parses (L-13: rules render
				// inline under their fields, not as toasts).
				const bedrooms = optionalNumber(value.bedrooms);
				const bathrooms = optionalNumber(value.bathrooms);
				const rent_amount = Number.parseInt(value.rent_amount, 10);
				const square_feet = optionalNumber(value.square_feet);

				const unitData = {
					property_id: value.property_id,
					unit_number: value.unit_number,
					bedrooms,
					bathrooms,
					square_feet: square_feet ?? undefined,
					rent_amount,
					rent_currency: "USD",
					rent_period: "monthly",
					status: value.status,
				};

				if (mode === "create") {
					const created = await createUnitMutation.mutateAsync(unitData);
					announceCreated(created);
				} else {
					if (!unit?.id) {
						toast.error("Unit ID is missing");
						return;
					}
					// The whole payload goes on every save, so the update hook counts
					// the sent property and number as changes and refreshes their
					// expense and label readers (unitUpdateInvalidation).
					await updateUnitMutation.mutateAsync({
						id: unit.id,
						// PROP-05: the shared unitData omits square_feet on clear
						// (square_feet ?? undefined); the edit path must send explicit
						// null so a cleared optional column is actually nulled.
						data: { ...unitData, square_feet },
					});
					// FORMFIX-08: the update mutation's createMutationCallbacks fires the
					// single success toast; no form-level duplicate.
				}

				// DASH-04, C-02: inside a modal, `onSuccess` closes in place
				// (router.back); the full page (no onSuccess) goes to a defined place.
				if (onSuccess) {
					onSuccess();
				} else {
					router.push(unitFormReturnPath(openedFromProperty));
				}
			} catch (error) {
				// FORMFIX-08: the mutation's onError (createMutationCallbacks ->
				// handleMutationError) surfaces the single error toast, including the
				// 409 "Conflict" toast. On a conflict, reconcile the cache so the stale
				// unit refetches; otherwise just log. No second toast, and no re-throw
				// (form-core re-throws onSubmit errors into the un-awaited handleSubmit).
				if (mode === "edit" && unit && isConflictError(error)) {
					handleConflictError("units", unit.id, queryClient, [
						unitQueries.detail(unit.id).queryKey,
						unitQueries.all(),
					]);
				}
				logger.error(`Unit ${mode} failed`, {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	// Reset form when unit data loads
	useEffect(() => {
		if (unit) {
			form.reset({
				property_id: unit.property_id ?? "",
				unit_number: unit.unit_number ?? "",
				bedrooms: unit.bedrooms?.toString() ?? "",
				bathrooms: unit.bathrooms?.toString() ?? "",
				square_feet: unit.square_feet?.toString() ?? "",
				rent_amount: unit.rent_amount?.toString() ?? "",
				status: (unit.status ?? "available") as
					| "available"
					| "occupied"
					| "maintenance"
					| "reserved",
			});
		}
	}, [unit, form]);

	const isSubmitting =
		mode === "create"
			? createUnitMutation.isPending
			: updateUnitMutation.isPending;

	return (
		// noValidate: the browser's own bubbles (min, step) would pre-empt the
		// inline field messages.
		<form
			onSubmit={(e) => {
				e.preventDefault();
				form.handleSubmit();
			}}
			className="space-y-6"
			noValidate
		>
			<UnitFormFields
				form={form}
				properties={properties}
				mode={mode}
				isSubmitting={isSubmitting}
				isAuthLoading={isAuthLoading}
			/>
		</form>
	);
}
