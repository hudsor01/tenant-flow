"use client";

import { useQuery } from "@tanstack/react-query";
import { Home, Plus } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { BulkImportDialog } from "#components/bulk-import/bulk-import-dialog";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import { unitBulkImportConfig } from "#components/units/bulk-import-config";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { useDeleteUnitMutation } from "#hooks/api/use-unit";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import {
	SINGLE_UNIT_PROPERTY_TYPES,
	toPropertyType,
} from "#lib/constants/status-types";
import { createLogger } from "#lib/frontend-logger";
import type { Unit } from "#types/core";
import { UnitDeleteDialog } from "./property-units-delete-dialog";
import { SingleUnitCard, SingleUnitNoData } from "./property-units-single-view";
import { UnitTableRow } from "./property-units-table-row";

const logger = createLogger({ component: "PropertyUnitsTable" });

interface PropertyUnitsTableProps {
	propertyId: string;
	propertyType?: string;
}

/**
 * PropertyUnitsTable - Displays units belonging to a property
 *
 * Two units or more always show as the full table, with add, import, edit and
 * delete, whatever the property's type: a single-unit type used to draw its
 * first unit alone and hide the rest (UX-5).
 *
 * With at most one unit, a single-unit type (SINGLE_FAMILY, CONDO, TOWNHOUSE)
 * shows a compact card for its unit, or asks "one unit or several?" when it
 * has none. Every other type shows the table from the start.
 *
 * Add and Edit open the unit routes (C-02): `/units/new?property=<id>` and
 * `/units/<id>/edit?property=<id>`, intercepted as modals over this page.
 */
export function PropertyUnitsTable({
	propertyId,
	propertyType,
}: PropertyUnitsTableProps) {
	/** "Several units" chosen on a single-unit type with no unit yet. */
	const [several, setSeveral] = useState(false);
	const [deletingUnit, setDeletingUnit] = useState<Unit | null>(null);
	// C-01: the deleted row's actions menu leaves with the row, so a confirmed
	// delete sends focus to the units region. It holds the card or the table, so
	// it stays when a delete leaves one unit and the table becomes the card.
	const unitsRegionRef = useRef<HTMLDivElement>(null);
	const unitsTitleId = useId();
	const deleteFocus = useDeleteFocusReturn(unitsRegionRef);

	const {
		data: units,
		isLoading,
		isError,
	} = useQuery({
		...unitQueries.byProperty(propertyId),
		enabled: !!propertyId,
	});

	const deleteUnitMutation = useDeleteUnitMutation();

	const handleDeleteUnit = async () => {
		if (!deletingUnit) return;
		deleteFocus.markConfirmed();

		try {
			await deleteUnitMutation.mutateAsync(deletingUnit.id);
			setDeletingUnit(null);
		} catch (error) {
			// FORMFIX-08: useDeleteUnitMutation's onError surfaces the single error
			// toast (errorContext "Delete unit"); only log here. The dialog stays open
			// because setDeletingUnit(null) is skipped on failure.
			logger.error("Delete unit failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	// The stored type read as the form's (any case, the multi_family alias); a
	// type outside the set is not a single-unit type.
	const storedType = propertyType ? toPropertyType(propertyType) : null;
	const isSingleUnit =
		storedType !== null && SINGLE_UNIT_PROPERTY_TYPES.includes(storedType);
	const unitList = units ?? [];
	const singleView = isSingleUnit && !several && unitList.length <= 1;
	const onlyUnit = unitList[0];
	const addUnitHref = `/units/new?property=${encodeURIComponent(propertyId)}`;

	// Loading skeleton
	if (isLoading) {
		return (
			<Card>
				<CardHeader className="flex flex-row items-center justify-between">
					<CardTitle className="flex items-center gap-2">
						<Home className="size-5" />
						Unit Details
					</CardTitle>
				</CardHeader>
				<CardContent>
					<Skeleton className="h-16 w-full" />
				</CardContent>
			</Card>
		);
	}

	// Error state
	if (isError) {
		return (
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Home className="size-5" />
						Unit Details
					</CardTitle>
				</CardHeader>
				<CardContent>
					<p className="mb-0 text-muted-foreground text-center py-4">
						Failed to load unit details. Please try again.
					</p>
				</CardContent>
			</Card>
		);
	}

	return (
		<>
			{/* tabIndex -1: where focus lands after a confirmed delete (C-01), and
			    after "Several units", whose button leaves with its card. */}
			<div
				ref={unitsRegionRef}
				role="region"
				aria-labelledby={unitsTitleId}
				tabIndex={-1}
				className="outline-none"
			>
				{singleView ? (
					onlyUnit ? (
						<SingleUnitCard unit={onlyUnit} titleId={unitsTitleId} />
					) : (
						<SingleUnitNoData
							titleId={unitsTitleId}
							addUnitHref={addUnitHref}
							onSeveral={() => {
								setSeveral(true);
								unitsRegionRef.current?.focus();
							}}
						/>
					)
				) : (
					<Card>
						<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
							<CardTitle id={unitsTitleId} className="flex items-center gap-2">
								<Home className="size-5" />
								Units ({unitList.length})
							</CardTitle>
							<div className="flex flex-wrap items-center gap-2">
								<BulkImportDialog
									config={unitBulkImportConfig(propertyId)}
									triggerLabel="Import Units"
								/>
								<Button asChild className="gap-2 min-h-11">
									<Link href={addUnitHref}>
										<Plus className="size-4" aria-hidden="true" />
										Add Unit
									</Link>
								</Button>
							</div>
						</CardHeader>
						<CardContent>
							{unitList.length === 0 ? (
								<div className="text-center py-8">
									<p className="text-muted-foreground mb-4">
										No units added to this property yet.
									</p>
									<Button asChild variant="outline" className="gap-2 min-h-11">
										<Link href={addUnitHref}>
											<Plus className="size-4" aria-hidden="true" />
											Add Your First Unit
										</Link>
									</Button>
								</div>
							) : (
								<div className="overflow-x-auto">
									<Table>
										<TableHeader>
											<TableRow>
												<TableHead>Unit #</TableHead>
												<TableHead className="hidden sm:table-cell">
													Beds/Baths
												</TableHead>
												<TableHead className="hidden md:table-cell">
													Sqft
												</TableHead>
												<TableHead>Rent</TableHead>
												<TableHead>Status</TableHead>
												<TableHead className="hidden lg:table-cell">
													Current Tenant
												</TableHead>
												<TableHead className="text-right">Actions</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{unitList.map((unit) => (
												<UnitTableRow
													key={unit.id}
													unit={unit}
													onDelete={setDeletingUnit}
												/>
											))}
										</TableBody>
									</Table>
								</div>
							)}
						</CardContent>
					</Card>
				)}
			</div>

			{/* Delete Confirmation Dialog */}
			<UnitDeleteDialog
				deletingUnit={deletingUnit}
				isPending={deleteUnitMutation.isPending}
				onConfirm={handleDeleteUnit}
				onCancel={() => setDeletingUnit(null)}
				focusReturn={deleteFocus.contentProps}
			/>
		</>
	);
}
