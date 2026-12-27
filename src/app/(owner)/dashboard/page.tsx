"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { toast } from "sonner";
import type { KpiBentoRowProps } from "#components/dashboard/components/kpi-helpers";
import { Dashboard } from "#components/dashboard/dashboard";
import { DashboardActivityCard } from "#components/dashboard/dashboard-activity-card";
import { ExpiringLeasesWidget } from "#components/dashboard/expiring-leases-widget";
import {
	isSetupComplete,
	SetupChecklist,
	type SetupProgress,
} from "#components/dashboard/setup-checklist";
import { ErrorBoundary } from "#components/error-boundary/error-boundary";
import { UpcomingKeyDatesCard } from "#components/key-dates/upcoming-key-dates-card";
import { OnboardingWizard } from "#components/onboarding/onboarding-wizard";
import { OwnerOnboardingTour } from "#components/tours/owner-onboarding-tour";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "#components/ui/empty";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import {
	useDashboardCharts,
	useDashboardStats,
	usePropertyPerformance,
} from "#hooks/api/use-dashboard-hooks";
import { DashboardEmptyState } from "./components/dashboard-empty-state";
import { DashboardLoadingSkeleton } from "./components/dashboard-loading-skeleton";

/**
 * Dashboard Content - Wires API hooks to Dashboard UI component
 */
function DashboardContent() {
	const searchParams = useSearchParams();

	// Return-journey toast: detect ?billing=updated after Stripe Customer Portal return
	useEffect(() => {
		if (searchParams.get("billing") === "updated") {
			toast.success("Subscription updated");
			const url = new URL(window.location.href);
			url.searchParams.delete("billing");
			window.history.replaceState({}, "", url.toString());
		}
	}, [searchParams]);

	// API Hooks
	const {
		data: statsData,
		isLoading: statsLoading,
		isError: statsError,
		dataUpdatedAt: statsUpdatedAt,
		refetch,
		isRefetching,
	} = useDashboardStats();
	const {
		data: chartsData,
		isLoading: chartsLoading,
		isError: chartsError,
	} = useDashboardCharts();
	const { data: performanceData, isLoading: performanceLoading } =
		usePropertyPerformance();
	// Every tenant the owner holds, lease or no lease: the stats' tenant
	// total counts only tenants on a lease, so it left "Add a tenant" open
	// after a tenant was added.
	const { data: tenantCount } = useQuery(tenantQueries.count());

	// Phase 3 KPI bento row — construct from existing hook returns (no new fetcher)
	const kpiData: KpiBentoRowProps = {
		isLoading: statsLoading || chartsLoading,
		stats: statsData?.stats ?? null,
		metricTrends: statsData?.metricTrends ?? null,
		timeSeries: chartsData?.timeSeries ?? null,
	};

	// Transform property performance
	const propertyPerformance = (() => {
		if (!performanceData) return [];

		return performanceData.map((prop) => ({
			id: prop.property_id,
			name: prop.property,
			address: prop.address_line1,
			totalUnits: prop.totalUnits,
			occupiedUnits: prop.occupiedUnits,
			monthlyRevenue: prop.monthlyRevenue,
			openMaintenance: prop.open_maintenance,
		}));
	})();

	// Loading state
	const isLoading = statsLoading || chartsLoading || performanceLoading;

	if (isLoading) {
		return <DashboardLoadingSkeleton />;
	}

	// The stats, charts and portfolio are one get_dashboard_data_v2 query
	// (use-dashboard-hooks), so refetching the stats retries all of them,
	// without a page reload that would drop the sidebar and filter state.
	// A failed first load has nothing to show: the error block. A failed
	// background refresh keeps the figures already on screen and says they
	// are not current (it replaced the whole dashboard with the error block,
	// dashboard audit follow-up 2026-12-13).
	const loadFailed = (statsError && !statsData) || (chartsError && !chartsData);
	const refreshFailed = !loadFailed && (statsError || chartsError);

	if (loadFailed) {
		return (
			<div className="flex flex-1 flex-col gap-6 p-6">
				<h1 className="typography-h1">Dashboard</h1>
				<Empty data-testid="dashboard-error">
					<EmptyHeader>
						<EmptyTitle>Unable to load dashboard data</EmptyTitle>
						<EmptyDescription className="mb-0">
							There was a problem loading your dashboard. Please try again.
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button
							type="button"
							disabled={isRefetching}
							onClick={() => void refetch()}
						>
							{isRefetching ? "Trying again…" : "Try again"}
						</Button>
					</EmptyContent>
				</Empty>
			</div>
		);
	}

	// How far setup has come. The `?.` guards a partial stats body (an older
	// cached shape) rather than reading a missing total as a crash. Tenants
	// come from their own count; until it loads (or if it fails), the stats'
	// leased-tenant total, which never exceeds it.
	const stats = statsData?.stats;
	const progress: SetupProgress = {
		properties: stats?.properties?.total ?? 0,
		units: stats?.units?.total ?? 0,
		tenants: tenantCount ?? stats?.tenants?.total ?? 0,
		leases: stats?.leases?.total ?? 0,
	};

	// Check for empty state
	const isEmpty =
		!statsData?.stats ||
		((statsData.stats.properties?.total ?? 0) === 0 &&
			(statsData.stats.tenants?.total ?? 0) === 0);

	if (isEmpty) {
		return <DashboardEmptyState progress={progress} />;
	}

	return (
		<div className="flex flex-1 flex-col">
			{refreshFailed ? (
				<div className="px-6 pt-6">
					<Alert data-testid="dashboard-refresh-error">
						<AlertTriangle aria-hidden="true" />
						<AlertTitle>Couldn't refresh the dashboard</AlertTitle>
						<AlertDescription>
							<p className="mb-0">
								These figures are from{" "}
								{new Date(statsUpdatedAt).toLocaleTimeString("en-US", {
									hour: "numeric",
									minute: "2-digit",
								})}
								.
							</p>
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={isRefetching}
								onClick={() => void refetch()}
							>
								{isRefetching ? "Trying again…" : "Try again"}
							</Button>
						</AlertDescription>
					</Alert>
				</div>
			) : null}
			{isSetupComplete(progress) ? null : (
				<div className="px-6 pt-6">
					<Card data-testid="setup-checklist-card">
						<CardHeader>
							<CardTitle>Finish setting up</CardTitle>
							<CardDescription>
								Your dashboard fills in once a tenant has a lease on a unit.
							</CardDescription>
						</CardHeader>
						<CardContent>
							<SetupChecklist progress={progress} />
						</CardContent>
					</Card>
				</div>
			)}
			<Dashboard
				kpiData={kpiData}
				monthlyRevenue={chartsData?.timeSeries?.monthlyRevenue ?? []}
				monthlyRevenue6mo={chartsData?.timeSeries?.monthlyRevenue6mo ?? []}
				units={
					statsData?.stats?.units
						? {
								occupied: statsData.stats.units.occupied,
								vacant: statsData.stats.units.vacant,
								total: statsData.stats.units.total,
							}
						: { occupied: 0, vacant: 0, total: 0 }
				}
				propertyPerformance={propertyPerformance}
			/>
			{/* items-start: each card is as tall as its own content. Stretched
			    to the activity card's height, one expiring lease stood above a
			    screen of empty card (dashboard audit 2026-12-12). */}
			<div className="grid grid-cols-1 items-start gap-6 px-6 pb-6 lg:grid-cols-2">
				<div className="grid min-w-0 grid-cols-1 gap-6">
					<ExpiringLeasesWidget />
					<UpcomingKeyDatesCard />
				</div>
				<DashboardActivityCard />
			</div>
		</div>
	);
}

/**
 * Owner Dashboard Homepage
 * URL: /dashboard
 *
 * The owner's dashboard: the portfolio summary, scheduled rent and
 * occupancy, what needs attention, the portfolio, leases ending soon and
 * recent activity.
 *
 * Auth: Protected by middleware role checks
 */
export default function DashboardPage() {
	return (
		<>
			{/* Onboarding overlays are non-critical. Isolate each in its own
			    error boundary with a silent fallback so a render fault (e.g. a
			    transient React hook error in the vendored tour store) is
			    captured to Sentry and degrades to "no overlay" instead of
			    bubbling past these siblings into the dashboard tree. */}
			<ErrorBoundary fallback={<></>}>
				<OnboardingWizard />
			</ErrorBoundary>
			<ErrorBoundary fallback={<></>}>
				<OwnerOnboardingTour />
			</ErrorBoundary>
			<div className="@container/main flex min-h-screen w-full flex-col bg-background">
				<ErrorBoundary
					fallback={
						<div className="p-6 lg:p-8">
							<div className="text-center py-16">
								<p className="mb-0 text-muted-foreground">
									Unable to load dashboard. Please refresh the page.
								</p>
							</div>
						</div>
					}
				>
					<Suspense fallback={<DashboardLoadingSkeleton />}>
						<DashboardContent />
					</Suspense>
				</ErrorBoundary>
			</div>
		</>
	);
}
