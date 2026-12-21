"use client";

import { useQuery } from "@tanstack/react-query";
import {
	CalendarClock,
	ChevronRight,
	CircleCheck,
	DoorOpen,
	type LucideIcon,
	Wrench,
} from "lucide-react";
import Link from "next/link";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import {
	EXPIRING_LEASE_WINDOW_DAYS,
	leaseQueries,
} from "#hooks/api/query-keys/lease-keys";
import { maintenanceQueries } from "#hooks/api/query-keys/maintenance-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import type { DashboardStats } from "#types/stats";

/** One thing to look at: a count, what it is, and where to act on it. */
interface AttentionItem {
	id: "vacant-units" | "open-maintenance" | "expiring-leases";
	icon: LucideIcon;
	title: string;
	detail: string | null;
	href: string;
}

/**
 * What the owner should look at today: vacant units and open maintenance from
 * the dashboard's stats, the open urgent requests from the maintenance stats
 * the maintenance page reads, and leases ending within
 * EXPIRING_LEASE_WINDOW_DAYS (60), the
 * window the expiring-leases card lists, from the same count query
 * (the card and this row said two numbers until the 2026-12-12 audit;
 * get_dashboard_data_v2's `expiringSoon` counts the same 60 days since
 * 20261213224546). A zero is left out, so an
 * owner with nothing pending sees one "all clear" line, not three zeros.
 *
 * Vacant units open the Applications page's link panel, which lists them to
 * share an application link for each (fix list 2026-12 UX-16: the units list
 * offered nothing to do about a vacancy). The panel lists units marked Vacant
 * (`available`); when the count holds only others (Maintenance, Reserved) the
 * row keeps the units list.
 *
 * It took the place of the Quick Actions card (dashboard audit 2026-12-12):
 * its four "add" shortcuts were already the dock's and the command
 * palette's, so the dashboard's third column listed tasks, not news.
 */
function buildAttentionItems(
	stats: Pick<DashboardStats, "units" | "maintenance">,
	expiring: number | undefined,
	urgent: number | undefined,
): AttentionItem[] {
	const items: AttentionItem[] = [];
	const vacant = stats.units.vacant;
	if (vacant > 0) {
		const inUnits = `${formatCount(stats.units.total, "unit")} in all`;
		const listable = stats.units.available > 0;
		items.push({
			id: "vacant-units",
			icon: DoorOpen,
			title: formatCount(vacant, "vacant unit"),
			detail: listable ? `${inUnits} · Share an application link` : inUnits,
			href: listable ? "/applications#application-links" : "/units",
		});
	}
	const open = stats.maintenance.open;
	if (open > 0) {
		items.push({
			id: "open-maintenance",
			icon: Wrench,
			title: formatCount(open, "open request"),
			// An unknown urgent count says so, rather than reading as none.
			detail:
				urgent === undefined
					? "Urgent count unavailable"
					: urgent > 0
						? `${urgent} urgent`
						: null,
			href: "/maintenance",
		});
	}
	if (expiring !== undefined && expiring > 0) {
		items.push({
			id: "expiring-leases",
			icon: CalendarClock,
			title: `${formatCount(expiring, "lease")} ending soon`,
			detail: `Within ${EXPIRING_LEASE_WINDOW_DAYS} days`,
			href: "/leases",
		});
	}
	return items;
}

/** Three placeholder rows, the shape of the card's links, while counts load. */
function AttentionSkeleton() {
	return (
		<div
			className="grid gap-2"
			aria-busy="true"
			data-testid="needs-attention-loading"
		>
			<span className="sr-only">Loading what needs attention</span>
			{[0, 1, 2].map((row) => (
				<div
					key={row}
					className="flex items-center gap-3 rounded-lg border border-border p-3"
					role="presentation"
				>
					<Skeleton className="size-9 shrink-0 rounded-md" />
					<div className="grid flex-1 gap-1.5">
						<Skeleton className="h-4 w-28" />
						<Skeleton className="h-3 w-20" />
					</div>
				</div>
			))}
		</div>
	);
}

export function NeedsAttentionCard({
	stats,
}: {
	stats: Pick<DashboardStats, "units" | "maintenance">;
}) {
	const today = useLocalToday();
	const expiringQuery = useQuery(leaseQueries.expiringCount(today));
	// Open urgent requests, as the maintenance page's Urgent KPI counts them
	// (get_maintenance_stats: priority 'urgent', not completed or cancelled).
	// The dashboard payload's byPriority counts every request, closed ones
	// included, so it cannot say how many open ones are urgent.
	const maintenanceQuery = useQuery(maintenanceQueries.stats());

	// Until both counts arrive the card cannot say what is pending, so it
	// shows placeholders rather than an "All clear" a moment later taken back.
	const loading = expiringQuery.isPending || maintenanceQuery.isPending;
	const expiring = expiringQuery.data;
	const urgent = maintenanceQuery.data?.urgent;
	const items = loading ? [] : buildAttentionItems(stats, expiring, urgent);
	// A failed expiring count leaves leases ending soon unknown, so nothing
	// may claim all clear. (A failed urgent count shows on the requests row:
	// with no open request, none is urgent.)
	const expiringUnknown = !loading && expiring === undefined;

	return (
		<Card data-tour="needs-attention" data-testid="needs-attention">
			<CardHeader>
				<CardTitle>Needs attention</CardTitle>
				<CardDescription>What to look at next</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-2">
				{loading ? (
					<AttentionSkeleton />
				) : items.length === 0 && !expiringUnknown ? (
					<Empty className="border-none p-4">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<CircleCheck aria-hidden="true" />
							</EmptyMedia>
							<EmptyTitle>All clear</EmptyTitle>
							<EmptyDescription className="mb-0">
								No vacant units, open requests or leases ending soon.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<>
						{items.length > 0 ? (
							<ul className="mt-0 mb-0 grid gap-2 pl-0 [&>li]:mb-0">
								{items.map(({ id, icon: Icon, title, detail, href }) => (
									<li key={id}>
										<Link
											href={href}
											prefetch={false}
											className="flex items-center gap-3 rounded-lg border border-border p-3 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring"
										>
											<span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-warning/10">
												<Icon
													aria-hidden="true"
													className="size-4 text-warning-text"
												/>
											</span>
											<span className="min-w-0 flex-1">
												<span className="block text-sm font-medium text-foreground">
													{title}
												</span>
												{detail ? (
													<span className="block text-xs text-muted-foreground">
														{detail}
													</span>
												) : null}
											</span>
											<ChevronRight
												aria-hidden="true"
												className="size-4 shrink-0 text-muted-foreground"
											/>
										</Link>
									</li>
								))}
							</ul>
						) : null}
						{expiringUnknown ? (
							<p
								className="mt-0 mb-0 text-sm text-muted-foreground"
								data-testid="needs-attention-expiring-error"
							>
								Couldn&apos;t load leases ending soon.{" "}
								<Link
									href="/leases"
									prefetch={false}
									className="font-medium text-primary-text underline-offset-4 hover:underline"
								>
									See your leases
								</Link>
							</p>
						) : null}
					</>
				)}
			</CardContent>
		</Card>
	);
}
