"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import type { LeaseListRow } from "#hooks/api/query-keys/lease-keys";
import { useCreateInspection } from "#hooks/api/use-inspection-mutations";
import { useLeaseList } from "#hooks/api/use-lease";
import { useCurrentUser } from "#hooks/use-current-user";
import { leaseStatusLabel } from "#lib/constants/status-types";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { DateInputWithYearMessage } from "#lib/forms/fields/date-input";
import { createLogger } from "#lib/frontend-logger";
import { INSPECTABLE_LEASE_STATUSES } from "#lib/inspections/inspectable-leases";
import { cn } from "#lib/utils";
import { hasAllowedYear } from "#lib/validation/date-year";
import type { CreateInspectionInput } from "#lib/validation/inspections";
import type { InspectionType } from "#types/sections/inspections";

const logger = createLogger({ component: "NewInspectionForm" });

const LEASE_HINT_ID = "lease-hint";

export function NewInspectionForm() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const { isLoading: isAuthLoading } = useCurrentUser();
	const createInspection = useCreateInspection();

	// The lease page links here with its lease (`?lease=`). It selects only a
	// lease the list offers, so any other value leaves the select empty.
	const [leaseId, setLeaseId] = useState(() => searchParams.get("lease") ?? "");
	const [inspectionType, setInspectionType] =
		useState<InspectionType>("move_in");
	const [scheduledDate, setScheduledDate] = useState("");

	const {
		data: leasesResponse,
		isLoading,
		isPlaceholderData,
	} = useLeaseList({
		statuses: INSPECTABLE_LEASE_STATUSES[inspectionType],
		limit: 100,
	});
	// After a type change the other type's list stands in as placeholder data
	// (keepPreviousData) until this type's arrives, so its rows are filtered
	// to this type's statuses and the list counts as loading.
	const loadingLeases = isLoading || isPlaceholderData;
	const offered: readonly string[] = INSPECTABLE_LEASE_STATUSES[inspectionType];
	const leases = (leasesResponse?.data ?? []).filter((lease) =>
		offered.includes(lease.lease_status),
	);
	const noLeases = !loadingLeases && leases.length === 0;

	const selectedLease = leases.find((l) => l.id === leaseId);

	async function handleSubmit(e: React.SubmitEvent) {
		e.preventDefault();

		if (!leaseId || !selectedLease) return;
		// The browser refuses it first; the field shows the message.
		if (!hasAllowedYear(scheduledDate)) return;

		// Get property_id from the unit's property relationship
		const propertyId = selectedLease.unit?.property?.id;
		if (!propertyId) return;

		const dto: CreateInspectionInput = {
			lease_id: leaseId,
			property_id: propertyId,
			unit_id: selectedLease.unit?.id ?? null,
			inspection_type: inspectionType,
			scheduled_date: scheduledDate || null,
		};

		// FORMFIX-08: catch the mutateAsync rejection locally so a failed insert
		// does not escape this async submit handler as an unhandled rejection
		// (duplicate Sentry capture + dev overlay). useCreateInspection's onError
		// already toasts; the navigation stays success-only inside the try.
		try {
			const result = await createInspection.mutateAsync(dto);
			const newId = (result as { id?: string }).id;
			if (newId) {
				router.push(`/inspections/${newId}`);
			}
		} catch (error) {
			logger.error("Failed to create inspection", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	// The lease's status names which lease of a unit this is: a unit can have
	// an active lease and the next one's draft.
	function getLeaseLabel(lease: LeaseListRow): string {
		const propertyName = lease.unit?.property?.name ?? "Property";
		const unitNumber = lease.unit?.unit_number;
		const place = unitNumber
			? `${propertyName} — ${formatUnitLabel(unitNumber) ?? unitNumber}`
			: propertyName;
		return `${place} (${leaseStatusLabel(lease.lease_status)})`;
	}

	// A lease the other type does not offer leaves the selection.
	function handleTypeChange(value: string) {
		if (value !== "move_in" && value !== "move_out") return;
		setInspectionType(value);
		const lease = leases.find((l) => l.id === leaseId);
		if (
			lease &&
			!INSPECTABLE_LEASE_STATUSES[value].some(
				(status) => status === lease.lease_status,
			)
		) {
			setLeaseId("");
		}
	}

	return (
		<form onSubmit={handleSubmit} className="space-y-6">
			{/* Lease selection */}
			<Field>
				<FieldLabel htmlFor="lease">Lease</FieldLabel>
				{/* QA 2026-11-29 F49: the list's one item was a disabled "No active
				    leases found" whenever the owner's leases were drafts or out
				    for signature, so the open list read as greyed out. The
				    trigger is disabled only while loading or with no lease to
				    offer, and the hint below says why. */}
				<Select
					value={selectedLease ? leaseId : ""}
					onValueChange={setLeaseId}
					disabled={loadingLeases || noLeases}
				>
					<SelectTrigger
						id="lease"
						aria-describedby={noLeases ? LEASE_HINT_ID : undefined}
						className="w-full"
					>
						<SelectValue
							placeholder={
								loadingLeases ? "Loading leases..." : "Select a lease"
							}
						/>
					</SelectTrigger>
					<SelectContent>
						{leases.map((lease) => (
							<SelectItem key={lease.id} value={lease.id}>
								{getLeaseLabel(lease)}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				{noLeases ? (
					<FieldDescription id={LEASE_HINT_ID}>
						{inspectionType === "move_in"
							? "No draft, pending or active lease to inspect. Add a lease first."
							: "No active or ended lease to inspect."}
					</FieldDescription>
				) : null}
			</Field>

			{/* Inspection type */}
			<Field>
				<FieldLabel htmlFor="inspection-type">Inspection type</FieldLabel>
				<Select value={inspectionType} onValueChange={handleTypeChange}>
					<SelectTrigger id="inspection-type" className="w-full">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="move_in">Move-In</SelectItem>
						<SelectItem value="move_out">Move-Out</SelectItem>
					</SelectContent>
				</Select>
			</Field>

			{/* Scheduled date */}
			<Field>
				<FieldLabel htmlFor="scheduled-date">
					Scheduled date (optional)
				</FieldLabel>
				<DateInputWithYearMessage
					id="scheduled-date"
					value={scheduledDate}
					onChange={(e) => setScheduledDate(e.target.value)}
				/>
			</Field>

			{/* Actions */}
			<div className="flex items-center gap-3 pt-2">
				<Button
					type="submit"
					disabled={
						!selectedLease || createInspection.isPending || isAuthLoading
					}
					className={cn("min-h-11", isAuthLoading && "animate-pulse")}
				>
					{createInspection.isPending ? "Creating..." : "Create Inspection"}
				</Button>
				<Button
					type="button"
					variant="outline"
					onClick={() => router.back()}
					className="min-h-11"
				>
					Cancel
				</Button>
			</div>
		</form>
	);
}
