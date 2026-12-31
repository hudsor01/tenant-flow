import { Building2, Plus, Search } from "lucide-react";
import Link from "next/link";
import type { RefObject } from "react";
import { BulkImportDialog } from "#components/bulk-import/bulk-import-dialog";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { type PropertyType, toPropertyType } from "#lib/constants/status-types";
import { intersectSelection } from "#lib/intersect-selection";
import type { PropertyStatus } from "#types/core";
import { propertyBulkImportConfig } from "./bulk-import-config";

export interface EmptyPropertiesProps {
	onAddProperty?: (() => void) | undefined;
	/** Where focus goes when a delete empties the list (C-01). */
	actionRef?: RefObject<HTMLButtonElement | null> | undefined;
}

export function EmptyProperties({
	onAddProperty,
	actionRef,
}: EmptyPropertiesProps) {
	// QA 2026-11-29 F13: the empty page keeps its title (it had no h1); the
	// Empty block carries the actions.
	return (
		<>
			<PropertiesTitle className="mb-8" />
			<Empty>
				<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
					<Building2 />
				</EmptyMedia>
				<EmptyHeader>
					<EmptyTitle>No properties yet</EmptyTitle>
					<EmptyDescription className="mb-0">
						Add your first property, or bring everything in from a spreadsheet.
					</EmptyDescription>
				</EmptyHeader>
				<div className="flex flex-wrap items-center justify-center gap-3 mt-2">
					<Button asChild variant="outline">
						<Link href="/import">Import a Spreadsheet</Link>
					</Button>
					<Button
						ref={actionRef}
						onClick={onAddProperty}
						className="gap-2"
						aria-label="Add your first property to the portfolio"
					>
						<Plus className="size-5" />
						Add Your First Property
					</Button>
				</div>
			</Empty>
		</>
	);
}

/** The page's h1 and description, shared by the header and the empty page. */
function PropertiesTitle({ className }: { className?: string }) {
	return (
		<div className={className}>
			<h1 className="typography-h1">Properties</h1>
			<p className="mb-0 text-sm text-muted-foreground mt-1">
				Manage your property portfolio
			</p>
		</div>
	);
}

export interface PropertiesHeaderProps {
	onAddProperty?: (() => void) | undefined;
}

export function PropertiesHeader({ onAddProperty }: PropertiesHeaderProps) {
	return (
		<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
			<PropertiesTitle />
			<div className="flex flex-wrap items-center gap-2">
				<BulkImportDialog
					config={propertyBulkImportConfig()}
					triggerLabel="Import Properties"
				/>
				<Button onClick={onAddProperty} className="gap-2 min-h-11">
					<Plus className="w-4 h-4" />
					Add Property
				</Button>
			</div>
		</div>
	);
}

interface NoResultsFilterProps {
	onClearFilters: () => void;
}

export function NoResultsFilter({ onClearFilters }: NoResultsFilterProps) {
	return (
		<Empty className="flex-none gap-3 py-12 border-0">
			<EmptyMedia className="text-muted-foreground/40 mb-3 [&_svg]:size-10">
				<Search />
			</EmptyMedia>
			<EmptyHeader>
				<EmptyDescription className="mb-0">
					No properties match your filters
				</EmptyDescription>
			</EmptyHeader>
			<div className="flex items-center gap-3 mt-2">
				<Button variant="link" onClick={onClearFilters}>
					Clear filters
				</Button>
			</div>
		</Empty>
	);
}

export function useBulkHandlers(
	selectedRows: Set<string>,
	properties: {
		id: string;
		status: PropertyStatus;
		propertyType: string;
	}[],
	openBulkEdit: (
		initialStatus: PropertyStatus,
		initialType: PropertyType | null,
	) => void,
	deletePropertyMutation: { mutateAsync: (id: string) => Promise<unknown> },
	clearSelection: () => void,
) {
	const handleBulkEditOpen = () => {
		if (selectedRows.size === 0) return;
		const firstSelected = properties.find((p) => selectedRows.has(p.id));
		if (firstSelected) {
			openBulkEdit(
				firstSelected.status,
				toPropertyType(firstSelected.propertyType),
			);
		}
	};

	// STATE-05: only ids still present in the active list, so a stale phantom
	// selection (already soft-deleted) can't be re-targeted. Read when the
	// confirmation opens, so its copy names the rows the delete acts on.
	const bulkDeleteTargets = (): string[] =>
		selectedRows.size === 0
			? []
			: intersectSelection(
					selectedRows,
					properties.map((p) => p.id),
				);

	// Runs only from the confirmation's Delete. The ids are the ones it named,
	// intersected again with the list as it is now, so a property that left the
	// list while the dialog was open is not re-targeted.
	const handleBulkDelete = async (confirmedIds: readonly string[]) => {
		const ids = intersectSelection(
			confirmedIds,
			properties.map((p) => p.id),
		);
		if (ids.length === 0) return;
		clearSelection();
		await Promise.allSettled(
			ids.map((id) => deletePropertyMutation.mutateAsync(id)),
		);
	};

	return { handleBulkEditOpen, bulkDeleteTargets, handleBulkDelete };
}
