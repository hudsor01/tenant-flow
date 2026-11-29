"use client";

import { BarChart3, LayoutGrid, List, Plus, Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import {
	MaintenanceInsightsSection,
	MaintenanceInsightsSkeleton,
} from "#components/analytics/maintenance-insights-section";
import { BlurFade } from "#components/ui/blur-fade";
import { Input } from "#components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group";
import type { MaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { MaintenanceKanban } from "./kanban/maintenance-kanban.client";
import { columns } from "./table/columns";
import { MaintenanceTableClient } from "./table/maintenance-table.client";

type ViewType = "kanban" | "table";

interface MaintenanceOverviewTabProps {
	searchQuery: string;
	onSearchChange: (value: string) => void;
	currentView: ViewType;
	onViewChange: (view: ViewType) => void;
	filteredRequests: MaintenanceListRow[];
	onViewAnalytics: () => void;
}

export function MaintenanceOverviewTab({
	searchQuery,
	onSearchChange,
	currentView,
	onViewChange,
	filteredRequests,
	onViewAnalytics,
}: MaintenanceOverviewTabProps) {
	return (
		<>
			{/* Quick Actions */}
			<BlurFade delay={0.35}>
				<div className="flex items-center gap-3 mb-6 overflow-x-auto pb-2">
					<Link
						href="/maintenance/new"
						className="flex items-center gap-2 px-4 py-2.5 border border-border rounded-lg hover:bg-muted/50 transition-colors shrink-0"
					>
						<div className="w-8 h-8 rounded-md bg-muted flex items-center justify-center">
							<Plus className="w-4 h-4" />
						</div>
						<div className="text-left">
							<div className="text-sm font-medium">New Request</div>
							<div className="text-xs text-muted-foreground">Create ticket</div>
						</div>
					</Link>
					<button
						onClick={onViewAnalytics}
						className="flex items-center gap-2 px-4 py-2.5 border border-border rounded-lg hover:bg-muted/50 transition-colors shrink-0"
					>
						<div className="w-8 h-8 rounded-md bg-muted flex items-center justify-center">
							<BarChart3 className="w-4 h-4" />
						</div>
						<div className="text-left">
							<div className="text-sm font-medium">Analytics</div>
							<div className="text-xs text-muted-foreground">View insights</div>
						</div>
					</button>
				</div>
			</BlurFade>

			{/* Standardized Toolbar: Search LEFT, View Toggle RIGHT */}
			<BlurFade delay={0.35}>
				<div className="bg-card border border-border rounded-lg overflow-hidden mb-6">
					<div className="px-4 py-3 border-b border-border flex items-center gap-3">
						{/* LEFT: Search */}
						<div className="relative w-64">
							<Search
								aria-hidden="true"
								className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none"
							/>
							<Input
								type="text"
								placeholder="Search requests..."
								aria-label="Search maintenance requests"
								value={searchQuery}
								onChange={(e) => onSearchChange(e.target.value)}
								className="pl-9"
							/>
						</div>

						{/* RIGHT: Clear + View Toggle */}
						<div className="flex items-center gap-3 ml-auto">
							{searchQuery && (
								<button
									onClick={() => onSearchChange("")}
									className="text-sm text-muted-foreground hover:text-foreground"
								>
									Clear
								</button>
							)}

							{/* One view switch (QA 2026-11-28 C-08): the ToggleGroup
							    primitive, a single-choice radio group named View mode,
							    as on properties, where two bare buttons told no one
							    which view was on. */}
							<ToggleGroup
								type="single"
								variant="outline"
								value={currentView}
								onValueChange={(value) => {
									if (value === "kanban" || value === "table")
										onViewChange(value);
								}}
								aria-label="View mode"
							>
								<ToggleGroupItem
									value="kanban"
									className="gap-1.5 px-3 text-sm"
								>
									<LayoutGrid aria-hidden="true" className="size-4" />
									Kanban
								</ToggleGroupItem>
								<ToggleGroupItem value="table" className="gap-1.5 px-3 text-sm">
									<List aria-hidden="true" className="size-4" />
									List
								</ToggleGroupItem>
							</ToggleGroup>
						</div>
					</div>
				</div>
			</BlurFade>

			{/* Content */}
			<BlurFade delay={0.4}>
				{currentView === "kanban" ? (
					<MaintenanceKanban initialRequests={filteredRequests} />
				) : (
					<div className="overflow-auto max-h-[calc(100vh-420px)]">
						<MaintenanceTableClient
							columns={columns}
							initialRequests={filteredRequests}
						/>
					</div>
				)}
			</BlurFade>
		</>
	);
}

export function MaintenanceInsightsTab() {
	return (
		<Suspense fallback={<MaintenanceInsightsSkeleton />}>
			<MaintenanceInsightsSection />
		</Suspense>
	);
}
