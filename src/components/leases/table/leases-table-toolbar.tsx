"use client";

import { Search } from "lucide-react";
import { Input } from "#components/ui/input";
import { NativeSelect } from "#components/ui/native-select";
import {
	EXPIRING_LEASE_LABEL,
	LEASE_STATUS_LABELS,
} from "#lib/constants/status-types";
import type { StatusFilter } from "#stores/leases-store";

interface LeasesTableToolbarProps {
	searchQuery: string;
	statusFilter: StatusFilter;
	onSearchChange: (value: string) => void;
	onStatusFilterChange: (filter: StatusFilter) => void;
}

export function LeasesTableToolbar({
	searchQuery,
	statusFilter,
	onSearchChange,
	onStatusFilterChange,
}: LeasesTableToolbarProps) {
	const handleClear = () => {
		onSearchChange("");
		onStatusFilterChange("all");
	};

	return (
		<div className="px-4 py-3 border-b border-border flex flex-col sm:flex-row sm:items-center gap-3">
			{/* Left: Search */}
			<div className="relative flex-1 max-w-sm">
				<Search
					aria-hidden="true"
					className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
				/>
				<Input
					type="text"
					placeholder="Search leases..."
					aria-label="Search leases"
					value={searchQuery}
					onChange={(e) => onSearchChange(e.target.value)}
					className="pl-9"
				/>
			</div>

			{/* Right: Clear + Filter */}
			<div className="flex items-center gap-2 sm:ml-auto">
				{(searchQuery || statusFilter !== "all") && (
					<button
						onClick={handleClear}
						className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
					>
						Clear
					</button>
				)}
				<NativeSelect
					value={statusFilter}
					aria-label="Filter by status"
					onChange={(e) => onStatusFilterChange(e.target.value as StatusFilter)}
				>
					<option value="all">All Statuses</option>
					<option value="active">{LEASE_STATUS_LABELS.active}</option>
					<option value="expiring">{EXPIRING_LEASE_LABEL}</option>
					<option value="draft">{LEASE_STATUS_LABELS.draft}</option>
					<option value="pending_signature">
						{LEASE_STATUS_LABELS.pending_signature}
					</option>
					<option value="ended">{LEASE_STATUS_LABELS.ended}</option>
					<option value="expired">{LEASE_STATUS_LABELS.expired}</option>
					<option value="terminated">{LEASE_STATUS_LABELS.terminated}</option>
				</NativeSelect>
			</div>
		</div>
	);
}
