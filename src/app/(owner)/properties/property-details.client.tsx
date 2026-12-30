"use client";

import { Building, Edit, MapPin, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DocumentsSection } from "#components/documents/documents-section";
import { PropertyExpensesCard } from "#components/expenses/property-expenses-card";
import { PropertyKeyDatesCard } from "#components/key-dates/property-key-dates-card";
import { PropertyImageGallery } from "#components/properties/property-image-gallery";
import { PropertyPerformanceSection } from "#components/properties/property-performance-section";
import { PropertyUnitsTable } from "#components/properties/property-units-table";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { ButtonGroup } from "#components/ui/button-group";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { useDeletePropertyMutation } from "#hooks/api/use-property-mutations";
import {
	propertyStatusLabel,
	propertyTypeLabel,
} from "#lib/constants/status-types";
import { createLogger } from "#lib/frontend-logger";
import type { Property } from "#types/core";

interface PropertyDetailsProps {
	property: Property;
}

/**
 * PropertyDetails - Full property detail view with units table
 *
 * Per spec:
 * - Property header with name, address, inline metadata
 * - Edit/Delete actions in header
 * - Units section (card for single-unit, table for multi-unit)
 * - Expenses card (the 5 latest-dated, Add expense)
 * - Property images gallery
 */
const logger = createLogger({ component: "PropertyDetails" });

export function PropertyDetails({ property }: PropertyDetailsProps) {
	const [deleteOpen, setDeleteOpen] = useState(false);
	const router = useRouter();
	const deletePropertyMutation = useDeletePropertyMutation();

	const handleDelete = async () => {
		try {
			await deletePropertyMutation.mutateAsync(property.id);
			// FORMFIX-08: useDeletePropertyMutation's createMutationCallbacks fires the
			// single success toast; no form-level duplicate.
			router.push("/properties");
		} catch (error) {
			// FORMFIX-08: the mutation's onError surfaces the single error toast; only log.
			logger.error("Delete property failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	const getStatusBadgeClass = (status: string | null) => {
		switch (status?.toLowerCase()) {
			case "active":
				return "bg-success/10 text-success-text";
			case "inactive":
				return "bg-muted text-muted-foreground";
			case "sold":
				return "bg-info/10 text-info-text";
			default:
				return "bg-success/10 text-success-text";
		}
	};

	return (
		<div className="space-y-6">
			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
				<div>
					<h1 className="typography-h2 tracking-tight">{property.name}</h1>
					<div className="flex items-center gap-2 mt-1 text-muted-foreground">
						<MapPin className="size-4 shrink-0" />
						<span>
							{property.address_line1}, {property.city}, {property.state}{" "}
							{property.postal_code}
						</span>
					</div>
					{/* Compact metadata row */}
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-sm text-muted-foreground">
						<span className="flex items-center gap-1.5">
							<Building className="size-3.5" />
							<span>
								{property.property_type
									? propertyTypeLabel(property.property_type)
									: "Not specified"}
							</span>
						</span>
						<span className="text-border" aria-hidden="true">
							·
						</span>
						<Badge
							variant="outline"
							className={`border-0 text-xs px-2 py-0 ${getStatusBadgeClass(property.status)}`}
						>
							{propertyStatusLabel(property.status)}
						</Badge>
						{property.created_at && (
							<>
								<span className="text-border" aria-hidden="true">
									·
								</span>
								<span>
									Added{" "}
									{new Date(property.created_at).toLocaleDateString("en-US", {
										year: "numeric",
										month: "short",
										day: "numeric",
									})}
								</span>
							</>
						)}
					</div>
				</div>
				<ButtonGroup>
					<Button asChild variant="outline" size="sm" className="min-h-11">
						<Link href={`/properties/${property.id}/edit`}>
							<Edit className="size-4 mr-2" aria-hidden="true" />
							Edit property
						</Link>
					</Button>
					<Button
						variant="outline"
						size="sm"
						className="min-h-11 text-destructive-text hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/20 dark:hover:text-destructive-text"
						onClick={() => setDeleteOpen(true)}
						aria-label="Delete property"
					>
						<Trash2 className="size-4" />
					</Button>
				</ButtonGroup>
			</div>

			{/* Performance Metrics */}
			<PropertyPerformanceSection propertyId={property.id} />

			{/* Units Section */}
			<PropertyUnitsTable
				propertyId={property.id}
				propertyType={property.property_type ?? ""}
			/>

			{/* Expenses (66.4 UI-16): the property's recent costs, and Add expense
			    with the property locked. */}
			<PropertyExpensesCard
				propertyId={property.id}
				propertyName={property.name}
				propertyStatus={property.status}
			/>

			{/* Key dates (phase 69) */}
			<PropertyKeyDatesCard
				propertyId={property.id}
				propertyStatus={property.status}
			/>

			{/* Property Images Gallery */}
			<Card>
				<CardHeader>
					<CardTitle>Property Images</CardTitle>
				</CardHeader>
				<CardContent>
					<PropertyImageGallery propertyId={property.id} editable={false} />
				</CardContent>
			</Card>

			{/* Documents (Phase 57) */}
			<DocumentsSection entityType="property" entityId={property.id} />

			{/* Delete Confirmation Dialog */}
			<AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							Delete property "{property.name}"?
						</AlertDialogTitle>
						{/* A soft delete (status 'inactive'): it does not cascade to the
						    units, and the app has no way to restore it. */}
						<AlertDialogDescription className="mb-0">
							It&apos;s removed from your property list. Its units and leases
							are kept, and its photos are deleted after 30 days.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction onClick={handleDelete} variant="destructive">
							{deletePropertyMutation.isPending ? "Deleting..." : "Delete"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
