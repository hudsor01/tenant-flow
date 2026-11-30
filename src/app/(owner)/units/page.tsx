"use client";

import { useQuery } from "@tanstack/react-query";
import { Home, Plus } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { DataTable } from "#components/data-table/data-table";
import { DataTableToolbar } from "#components/data-table/data-table-toolbar";
import { UnitDeleteDialog } from "#components/properties/property-units-delete-dialog";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import { type UnitListRow, unitQueries } from "#hooks/api/query-keys/unit-keys";
import { useDeleteUnitMutation } from "#hooks/api/use-unit";
import { useClientDataTable } from "#hooks/use-client-data-table";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import { createLogger } from "#lib/frontend-logger";
import { unitColumns } from "./columns";
import { UnitsStatCards } from "./units-stat-cards";

const logger = createLogger({ component: "UnitsPage" });

const NO_UNIT_STATS = {
	total: 0,
	occupied: 0,
	vacant: 0,
	maintenance: 0,
	occupancyRate: 0,
};

/**
 * The one units list (QA 2026-11-29 F21). /properties/units ("Unit
 * Management") listed the same units with its own tiles and the dashboard's
 * revenue chart; it now redirects here, and its tiles (rebuilt on the Stat
 * primitive, F20), table and row actions live on this page. Every unit loads,
 * grouped by property and in unit-number order (F23): `list({ limit: 100 })`
 * showed the newest 100 in creation order.
 */
export default function UnitsPage() {
	const {
		data: unitsData,
		isLoading,
		error,
	} = useQuery(unitQueries.allUnits());
	const { data: unitsStats } = useQuery(unitQueries.stats());

	// C-01: one confirmation for the page, not one per row. A row's actions
	// menu leaves the list with the row it deletes, so a confirmed delete
	// sends focus to the unit list region, which outlives the empty state.
	const [unitToDelete, setUnitToDelete] = useState<UnitListRow | null>(null);
	const deleteUnit = useDeleteUnitMutation();
	const listRegionRef = useRef<HTMLDivElement>(null);
	const deleteFocus = useDeleteFocusReturn(listRegionRef);

	const units = unitsData ?? [];

	const handleDeleteConfirm = async () => {
		if (!unitToDelete) return;
		deleteFocus.markConfirmed();
		try {
			await deleteUnit.mutateAsync(unitToDelete.id);
			// FORMFIX-08: useDeleteUnitMutation's createMutationCallbacks fires the
			// single success toast; no form-level duplicate.
			setUnitToDelete(null);
		} catch (error) {
			// FORMFIX-08: the mutation's onError surfaces the single error toast; only log.
			logger.error("Unit deletion operation failed", {
				action: "unit_delete_failed",
				metadata: {
					unit_id: unitToDelete.id,
					unit_number: unitToDelete.unit_number,
					error: error instanceof Error ? error.message : String(error),
				},
			});
		}
	};

	const { table } = useClientDataTable({
		data: units,
		columns: unitColumns,
		meta: { onRowDelete: setUnitToDelete },
		enableRowSelection: false,
		initialState: {
			pagination: {
				pageIndex: 0,
				pageSize: 10,
			},
		},
	});

	if (error) {
		return (
			<div className="p-6 lg:p-8">
				<OwnerErrorBox
					title="Error Loading Units"
					message="Failed to load units"
				/>
			</div>
		);
	}

	if (isLoading) {
		return (
			<div className="p-6 lg:p-8 space-y-6">
				<div className="flex-between">
					<div>
						<Skeleton className="h-8 w-24 mb-2" />
						<Skeleton className="h-5 w-64" />
					</div>
					<Skeleton className="h-10 w-28" />
				</div>
				<div className="space-y-2">
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
				</div>
			</div>
		);
	}

	return (
		<div className="p-6 lg:p-8 space-y-6">
			{/* Header */}
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
				<div>
					<h1 className="typography-h1">Units</h1>
					<p className="mb-0 text-muted-foreground">
						Manage your rental units across all properties
					</p>
				</div>
				<AddUnitLink />
			</div>

			<UnitsStatCards stats={unitsStats ?? NO_UNIT_STATS} />

			{/* tabIndex -1: where focus lands after a confirmed delete (C-01);
			    it holds the empty state too, so it outlives the last unit's
			    delete. */}
			<div
				ref={listRegionRef}
				role="region"
				aria-label="Unit list"
				tabIndex={-1}
				className="outline-none"
			>
				{units.length === 0 ? (
					<Empty>
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<Home />
							</EmptyMedia>
							<EmptyTitle>No units found</EmptyTitle>
							<EmptyDescription className="mb-0">
								Get started by creating your first unit
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<DataTable table={table}>
						<DataTableToolbar table={table} />
					</DataTable>
				)}
			</div>

			<UnitDeleteDialog
				deletingUnit={unitToDelete}
				isPending={deleteUnit.isPending}
				onConfirm={handleDeleteConfirm}
				onCancel={() => setUnitToDelete(null)}
				focusReturn={deleteFocus.contentProps}
			/>
		</div>
	);
}

/**
 * Opens the unit route, intercepted as a modal over the list (QA 2026-11-28
 * C-02, D11): the one create form, not a dialog of its own. The list names no
 * property, so the form asks for one.
 */
function AddUnitLink() {
	return (
		<Button asChild>
			<Link href="/units/new">
				<Plus className="size-4" aria-hidden="true" />
				Add Unit
			</Link>
		</Button>
	);
}
