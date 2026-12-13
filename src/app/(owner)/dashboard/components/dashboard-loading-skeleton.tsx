import { Skeleton } from "#components/ui/skeleton";

/**
 * Dashboard Loading Skeleton
 *
 * Mirrors the loaded dashboard block for block, so nothing jumps when the
 * data lands (dashboard audit 2026-12-12: the old skeleton drew a 75% chart
 * and a quick-actions column, with no KPI row at all): the heading and its
 * summary line, four KPI tiles, the chart (half), occupancy and needs
 * attention (a quarter each), then the portfolio table.
 */
export function DashboardLoadingSkeleton() {
	return (
		<div
			data-testid="dashboard-loading"
			aria-busy="true"
			className="@container/dashboard flex flex-1 flex-col gap-6 p-6"
		>
			<div className="flex flex-col gap-4">
				<div>
					<Skeleton className="h-8 w-48" />
					<Skeleton className="mt-2 h-4 w-64" />
				</div>
				<div className="grid grid-cols-1 gap-4 @2xl/dashboard:grid-cols-2 @4xl/dashboard:grid-cols-4">
					{Array.from({ length: 4 }).map((_, i) => (
						<div key={i} className="rounded-lg border bg-card p-4 shadow-sm">
							<Skeleton className="h-4 w-24" />
							<Skeleton className="mt-2 h-9 w-28" />
							<Skeleton className="mt-2 h-4 w-36" />
						</div>
					))}
				</div>
			</div>

			<div className="grid grid-cols-1 gap-6 @4xl/dashboard:grid-cols-4">
				<div className="rounded-lg border p-6 @4xl/dashboard:col-span-2">
					<Skeleton className="mb-2 h-6 w-40" />
					<Skeleton className="mb-4 h-4 w-28" />
					<Skeleton className="h-64 w-full" />
				</div>
				<div className="rounded-lg border p-6">
					<Skeleton className="mb-2 h-6 w-28" />
					<Skeleton className="mb-6 h-4 w-24" />
					<Skeleton className="mx-auto size-40 rounded-full" />
				</div>
				<div className="rounded-lg border p-6">
					<Skeleton className="mb-2 h-6 w-36" />
					<Skeleton className="mb-4 h-4 w-28" />
					<div className="space-y-2">
						{Array.from({ length: 3 }).map((_, i) => (
							<Skeleton key={i} className="h-14 w-full rounded-lg" />
						))}
					</div>
				</div>
			</div>

			<div className="flex flex-col gap-3">
				<Skeleton className="h-6 w-28" />
				<div className="overflow-hidden rounded-lg border">
					<div className="flex items-center gap-3 border-b px-4 py-3">
						<Skeleton className="h-9 w-64" />
						<div className="ml-auto flex items-center gap-3">
							<Skeleton className="h-9 w-24" />
							<Skeleton className="h-9 w-35" />
						</div>
					</div>
					<div className="p-4">
						{Array.from({ length: 4 }).map((_, i) => (
							<div
								key={i}
								className="flex items-center gap-4 border-b py-3 last:border-0"
							>
								<Skeleton className="h-5 flex-1" />
								<Skeleton className="h-5 w-20" />
								<Skeleton className="h-5 w-24" />
								<Skeleton className="h-5 w-20" />
								<Skeleton className="h-5 w-20" />
							</div>
						))}
					</div>
				</div>
			</div>
		</div>
	);
}
