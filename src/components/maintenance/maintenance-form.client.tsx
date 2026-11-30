"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "#components/ui/button";
import { Skeleton } from "#components/ui/skeleton";
import {
	useMaintenanceRequestCreateMutation,
	useMaintenanceRequestUpdateMutation,
} from "#hooks/api/use-maintenance";
import { useAllProperties } from "#hooks/api/use-properties";
import { useAllUnits } from "#hooks/api/use-unit";
import { useCurrentUser } from "#hooks/use-current-user";
import { useMaintenanceForm } from "#hooks/use-maintenance-form";
import { cn } from "#lib/utils";
import type {
	MaintenancePriority,
	MaintenanceRequest,
	MaintenanceRequestWithExtras,
	Unit,
} from "#types/core";
import { MaintenanceFormFields } from "./maintenance-form-fields";

interface MaintenanceFormProps {
	mode: "create" | "edit";
	/** The request being edited; its vendorName names an inactive vendor. */
	request?: MaintenanceRequestWithExtras & { vendorName?: string | null };
	/**
	 * Create only: runs with the new request instead of opening it. The
	 * intercepting modal passes one that closes it (`router.back()`); pushing
	 * from inside the modal would leave it open over the new page. The success
	 * toast then offers the request through its View action.
	 */
	onSuccess?: (created: MaintenanceRequest) => void;
}

const CREATED_TOAST = "Maintenance request created";

export function MaintenanceForm({
	mode,
	request,
	onSuccess,
}: MaintenanceFormProps) {
	const router = useRouter();
	const { isLoading: isAuthLoading } = useCurrentUser();
	const createRequest = useMaintenanceRequestCreateMutation();
	const updateRequest = useMaintenanceRequestUpdateMutation();

	// Every property, by name: `usePropertyList()` held the 50 newest (QA
	// 2026-11-29).
	const { data: propertiesData, isLoading: propertiesLoading } =
		useAllProperties();
	const { data: unitsData, isLoading: unitsLoading } = useAllUnits();

	const extendedRequest = request as MaintenanceRequestWithExtras | undefined;

	const form = useMaintenanceForm({
		mode,
		defaultValues: {
			title: extendedRequest?.title ?? "",
			description: extendedRequest?.description ?? "",
			priority: (extendedRequest?.priority as MaintenancePriority) ?? "low",
			unit_id: extendedRequest?.unit_id ?? "",
			tenant_id: extendedRequest?.tenant_id ?? "",
			estimated_cost: extendedRequest?.estimated_cost?.toString() ?? "",
			scheduled_date: extendedRequest?.scheduled_date ?? "",
			vendor_id: extendedRequest?.vendor_id ?? "",
		},
		createMutation: createRequest,
		updateMutation: updateRequest,
		...(request?.id && { requestId: request.id }),
		...(request?.version !== undefined && { version: request.version }),
		onSuccess: (saved) => {
			if (mode === "edit") {
				router.back();
				return;
			}
			if (onSuccess) {
				toast.success(CREATED_TOAST, {
					action: {
						label: "View",
						onClick: () => router.push(`/maintenance/${saved.id}`),
					},
				});
				onSuccess(saved);
				return;
			}
			toast.success(CREATED_TOAST);
			router.push(`/maintenance/${saved.id}`);
		},
	});

	const unitsByProperty = (() => {
		if (!unitsData || !propertiesData) return new Map<string, Unit[]>();
		const grouped = new Map<string, Unit[]>();
		for (const unit of unitsData) {
			const existing = grouped.get(unit.property_id) ?? [];
			grouped.set(unit.property_id, [...existing, unit]);
		}
		return grouped;
	})();

	const isLoading = propertiesLoading || unitsLoading;

	// The form fills its container: the route modal (wide) and FormPage
	// (max-w-2xl) set the column. Its own max-w-3xl mx-auto was redundant on
	// the page and centred a narrower column in the dialog (QA 2026-11-29).
	return isLoading ? (
		<div className="grid gap-6" aria-busy="true">
			{[1, 2, 3, 4, 5].map((i) => (
				<Skeleton key={i} className="h-10 w-full" />
			))}
		</div>
	) : (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				form.handleSubmit();
			}}
			noValidate
		>
			<div className="grid gap-6">
				<MaintenanceFormFields
					form={form}
					propertiesData={propertiesData}
					unitsByProperty={unitsByProperty}
					currentVendorName={request?.vendorName ?? null}
				/>

				<div className="flex justify-end gap-4 border-t pt-6">
					<Button
						type="button"
						variant="outline"
						onClick={() => router.back()}
						disabled={createRequest.isPending || updateRequest.isPending}
					>
						Cancel
					</Button>
					<Button
						type="submit"
						disabled={
							createRequest.isPending ||
							updateRequest.isPending ||
							isAuthLoading
						}
						className={cn(isAuthLoading && "animate-pulse")}
					>
						{createRequest.isPending
							? "Creating..."
							: updateRequest.isPending
								? "Saving..."
								: mode === "create"
									? "Create Request"
									: "Save Changes"}
					</Button>
				</div>
			</div>
		</form>
	);
}
