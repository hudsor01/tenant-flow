"use client";

import { LayoutGrid, List, Search } from "lucide-react";
import { Input } from "#components/ui/input";
import { NativeSelect } from "#components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group";
import {
	PROPERTY_TYPE_OPTIONS,
	toPropertyType,
	UNIT_STATUS_LABELS,
} from "#lib/constants/status-types";
import type { PropertyTypeFilter } from "#stores/properties-store";

type StatusFilter = "all" | "occupied" | "available" | "maintenance";
type ViewMode = "grid" | "table";

/** The type select's value as a filter: "all", or the type it names. */
function toPropertyTypeFilter(value: string): PropertyTypeFilter {
	return toPropertyType(value) ?? "all";
}

interface PropertyToolbarProps {
	searchQuery: string;
	statusFilter: StatusFilter;
	typeFilter: PropertyTypeFilter;
	viewMode: ViewMode;
	filteredCount: number;
	onSearchChange: (value: string) => void;
	onStatusFilterChange: (filter: StatusFilter) => void;
	onTypeFilterChange: (type: PropertyTypeFilter) => void;
	onViewModeChange: (mode: ViewMode) => void;
}

export function PropertyToolbar({
	searchQuery,
	statusFilter,
	typeFilter,
	viewMode,
	filteredCount,
	onSearchChange,
	onStatusFilterChange,
	onTypeFilterChange,
	onViewModeChange,
}: PropertyToolbarProps) {
	return (
		<div className="px-4 py-3 border-b border-border flex items-center gap-3 flex-wrap">
			{/* LEFT: Search + Filters */}
			<div className="relative w-64">
				<Search
					aria-hidden="true"
					className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
				/>
				<Input
					type="search"
					placeholder="Search properties..."
					value={searchQuery}
					onChange={(e) => onSearchChange(e.target.value)}
					className="pl-9"
					aria-label="Search properties by name, address, or city"
				/>
			</div>

			<NativeSelect
				value={statusFilter}
				onChange={(e) => onStatusFilterChange(e.target.value as StatusFilter)}
				aria-label="Filter by status"
			>
				<option value="all">All Statuses</option>
				<option value="occupied">Fully Occupied</option>
				<option value="available">{`Has ${UNIT_STATUS_LABELS.available}`}</option>
				<option value="maintenance">Has Maintenance</option>
			</NativeSelect>

			<NativeSelect
				value={typeFilter}
				onChange={(e) =>
					onTypeFilterChange(toPropertyTypeFilter(e.target.value))
				}
				aria-label="Filter by property type"
			>
				<option value="all">All Types</option>
				{PROPERTY_TYPE_OPTIONS.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</NativeSelect>

			{/* RIGHT: Count + View Toggle */}
			<div className="flex items-center gap-3 ml-auto">
				<span className="text-sm text-muted-foreground hidden sm:block tabular-nums">
					{filteredCount} {filteredCount === 1 ? "property" : "properties"}
				</span>

				{/* One view switch (QA 2026-11-28 C-08): the ToggleGroup primitive,
				    a single-choice radio group, as the dashboard's range switch is,
				    where two bare buttons declared role="tab" with no tabpanel. */}
				<ToggleGroup
					type="single"
					variant="outline"
					value={viewMode}
					onValueChange={(value) => {
						if (value === "table" || value === "grid") onViewModeChange(value);
					}}
					aria-label="View mode"
				>
					<ToggleGroupItem value="table" className="gap-1.5 px-3 text-sm">
						<List aria-hidden="true" className="size-4" />
						Table
					</ToggleGroupItem>
					<ToggleGroupItem value="grid" className="gap-1.5 px-3 text-sm">
						<LayoutGrid aria-hidden="true" className="size-4" />
						Grid
					</ToggleGroupItem>
				</ToggleGroup>
			</div>
		</div>
	);
}
