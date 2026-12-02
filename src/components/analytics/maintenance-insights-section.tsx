"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { DollarSign, TrendingUp, Wrench } from "lucide-react";
import dynamic from "next/dynamic";
import { DataTable } from "#components/data-table/data-table";
import { DataTableToolbar } from "#components/data-table/data-table-toolbar";
import { maintenanceStatusLabel } from "#components/maintenance/detail/maintenance-utils";
import { ChartLoadingSkeleton } from "#components/shared/chart-loading-skeleton";
import { BlurFade } from "#components/ui/blur-fade";
import { Skeleton } from "#components/ui/skeleton";
import { analyticsQueries } from "#hooks/api/use-analytics";
import { useClientDataTable } from "#hooks/use-client-data-table";
import { useIsClient } from "#hooks/use-is-client";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCurrency } from "#lib/utils/currency";
import type {
	MaintenanceCategoryBreakdown,
	MaintenanceCostSummary,
} from "#types/analytics";

const MaintenanceTrendChart = dynamic(
	() => import("./maintenance-charts").then((mod) => mod.MaintenanceTrendChart),
	{ ssr: false, loading: () => <ChartLoadingSkeleton /> },
);

const MaintenanceCostChart = dynamic(
	() => import("./maintenance-charts").then((mod) => mod.MaintenanceCostChart),
	{ ssr: false, loading: () => <ChartLoadingSkeleton /> },
);

export function MaintenanceInsightsSkeleton() {
	return (
		<div className="space-y-6">
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				<div className="bg-card border border-border rounded-lg p-6">
					<Skeleton className="h-5 w-32 mb-2" />
					<Skeleton className="h-4 w-48 mb-6" />
					<Skeleton className="h-64 w-full" />
				</div>
				<div className="bg-card border border-border rounded-lg p-6">
					<Skeleton className="h-5 w-32 mb-2" />
					<Skeleton className="h-4 w-40 mb-6" />
					<Skeleton className="h-64 w-full" />
				</div>
			</div>
			<div className="bg-card border border-border rounded-lg p-6">
				<Skeleton className="h-5 w-40 mb-2" />
				<Skeleton className="h-4 w-56 mb-6" />
				<Skeleton className="h-64 w-full" />
			</div>
		</div>
	);
}

function CategoryBreakdownTable({
	entries,
}: {
	entries: MaintenanceCategoryBreakdown[];
}) {
	const columns: ColumnDef<MaintenanceCategoryBreakdown>[] = [
		{
			// get_maintenance_analytics has no category taxonomy: each row is a
			// request status (by_status), so the column says so and names it. It
			// filters and sorts on the label it shows ("In Progress"), not the
			// stored slug ("in_progress"), so a search for what is on screen
			// finds it.
			id: "category",
			accessorFn: (row) => maintenanceStatusLabel(row.category),
			header: "Status",
			meta: {
				label: "Status",
				variant: "text",
				placeholder: "Search status...",
			},
			enableColumnFilter: true,
			cell: ({ row }) => (
				<span className="font-medium">
					{maintenanceStatusLabel(row.original.category)}
				</span>
			),
		},
		{
			id: "count",
			accessorKey: "count",
			header: "Count",
			meta: {
				label: "Count",
				variant: "number",
			},
			enableColumnFilter: true,
			cell: ({ row }) => <div className="text-right">{row.original.count}</div>,
		},
	];

	const { table } = useClientDataTable({
		data: entries,
		columns,
		initialState: {
			pagination: {
				pageIndex: 0,
				pageSize: 8,
			},
		},
		// UIX-01: the /maintenance route's List view (MaintenanceTableClient) owns the
		// default `page`/`perPage` nuqs params, and those persist across the Radix tab
		// switch — so without a namespace this insights table would mount on the list's
		// leftover page number (e.g. "page 2" → blank). Namespace its URL keys.
		queryKeys: {
			page: "catPage",
			perPage: "catPerPage",
			sort: "catSort",
			filters: "catFilters",
			joinOperator: "catJoin",
		},
	});

	if (!entries.length) {
		return (
			<div className="text-center text-muted-foreground py-8">
				No maintenance requests yet
			</div>
		);
	}

	return (
		<DataTable table={table}>
			<DataTableToolbar table={table} />
		</DataTable>
	);
}

/**
 * The cost card's line: the spend to date, and the average per request with
 * costs, naming its denominator (get_maintenance_analytics, 20261110123122).
 */
export function costSummaryLine(costs: MaintenanceCostSummary | null): string {
	if (costs === null) return "Spend on your requests, to date";
	if (costs.costedRequests === 0 || costs.averageCost === null) {
		return "No expenses recorded on your requests yet";
	}
	const requests =
		costs.costedRequests === 1
			? "1 request with costs"
			: `${costs.costedRequests} requests with costs`;
	return `${formatCurrency(costs.totalCost)} to date · ${formatCurrency(costs.averageCost)} average across ${requests}`;
}

export function MaintenanceInsightsSection() {
	// Owner data loads in the browser only: rendered on the server, the
	// suspense query below would run there without a session (useIsClient).
	const isClient = useIsClient();
	if (!isClient) return <MaintenanceInsightsSkeleton />;
	return <MaintenanceInsightsSectionContent />;
}

function MaintenanceInsightsSectionContent() {
	const today = useLocalToday();
	const { data } = useSuspenseQuery(
		analyticsQueries.maintenancePageData(today),
	);

	const { trends, costs, costBreakdown, categoryBreakdown } = data;

	return (
		<div className="space-y-6">
			{/* Charts Row */}
			<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
				<BlurFade delay={0.1} className="h-full">
					<div className="h-full bg-card border border-border rounded-lg p-6">
						<div className="flex items-center justify-between mb-6">
							<div>
								<h2 className="font-medium text-foreground text-title-3 tracking-normal">
									Request trends
								</h2>
								<p className="mb-0 text-sm text-muted-foreground">
									Completed each month, and open at month end
								</p>
							</div>
							<TrendingUp className="w-5 h-5 text-muted-foreground" />
						</div>
						<MaintenanceTrendChart points={trends} />
					</div>
				</BlurFade>

				<BlurFade delay={0.2} className="h-full">
					<div className="h-full bg-card border border-border rounded-lg p-6">
						<div className="flex items-center justify-between mb-6">
							<div>
								<h2 className="font-medium text-foreground text-title-3 tracking-normal">
									Spend by vendor
								</h2>
								<p className="mb-0 text-sm text-muted-foreground">
									{costSummaryLine(costs)}
								</p>
							</div>
							<DollarSign className="w-5 h-5 text-muted-foreground" />
						</div>
						<MaintenanceCostChart
							entries={costBreakdown}
							available={costs !== null}
						/>
					</div>
				</BlurFade>
			</div>

			{/* Requests by status (get_maintenance_analytics' by_status) */}
			<BlurFade delay={0.3}>
				<div className="bg-card border border-border rounded-lg p-6">
					<div className="flex items-center justify-between mb-6">
						<div>
							<h2 className="font-medium text-foreground text-title-3 tracking-normal">
								Requests by status
							</h2>
							<p className="mb-0 text-sm text-muted-foreground">
								Request counts by status
							</p>
						</div>
						<Wrench className="w-5 h-5 text-muted-foreground" />
					</div>
					<CategoryBreakdownTable entries={categoryBreakdown} />
				</div>
			</BlurFade>
		</div>
	);
}
