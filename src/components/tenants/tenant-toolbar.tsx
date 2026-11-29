"use client";

import { LayoutGrid, List, Search } from "lucide-react";
import { Input } from "#components/ui/input";
import { NativeSelect } from "#components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group";
import { LEASE_STATUS_LABELS } from "#lib/constants/status-types";
import type { TenantStatusFilter } from "#stores/tenants-store";

interface TenantToolbarProps {
	searchQuery: string;
	onSearchChange: (value: string) => void;
	statusFilter: TenantStatusFilter;
	onStatusFilterChange: (value: TenantStatusFilter) => void;
	viewMode: "table" | "grid";
	onViewModeChange: (mode: "table" | "grid") => void;
	filteredCount: number;
}

export function TenantToolbar({
	searchQuery,
	onSearchChange,
	statusFilter,
	onStatusFilterChange,
	viewMode,
	onViewModeChange,
	filteredCount,
}: TenantToolbarProps) {
	return (
		// The toolbar wraps: the 16rem search, the status filter and the
		// view toggle did not fit one line below 400px, and the card clips
		// its overflow, so Table and Grid sat past the viewport, out of reach
		// (66.2-39 fix round 4, Part 8e). Below sm the search takes the line.
		<div className="px-4 py-3 border-b border-border flex flex-wrap items-center gap-3">
			{/* LEFT: Search + Filters */}
			<div className="relative w-full sm:w-64">
				<Search
					aria-hidden="true"
					className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
				/>
				<Input
					type="text"
					aria-label="Search tenants"
					placeholder="Search tenants..."
					value={searchQuery}
					onChange={(e) => onSearchChange(e.target.value)}
					className="pl-9"
				/>
			</div>

			<NativeSelect
				aria-label="Filter by status"
				value={statusFilter}
				onChange={(e) =>
					onStatusFilterChange(e.target.value as TenantStatusFilter)
				}
			>
				<option value="all">All Statuses</option>
				<option value="active">{LEASE_STATUS_LABELS.active}</option>
				<option value="pending_signature">
					{LEASE_STATUS_LABELS.pending_signature}
				</option>
				<option value="ended">{LEASE_STATUS_LABELS.ended}</option>
				<option value="expired">{LEASE_STATUS_LABELS.expired}</option>
				<option value="terminated">{LEASE_STATUS_LABELS.terminated}</option>
			</NativeSelect>

			{/* RIGHT: Count + View Toggle */}
			<div className="flex items-center gap-3 ml-auto">
				<span className="text-sm text-muted-foreground hidden sm:block tabular-nums">
					{filteredCount} {filteredCount === 1 ? "tenant" : "tenants"}
				</span>

				{/* One view switch (QA 2026-11-28 C-08): the ToggleGroup primitive,
				    a single-choice radio group named View mode, as on properties,
				    where two bare buttons told no one which view was on. */}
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
