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
import {
	EXPIRING_LEASE_WINDOW_DAYS,
	leaseQueries,
} from "#hooks/api/query-keys/lease-keys";
import { maintenanceQueries } from "#hooks/api/query-keys/maintenance-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import type { DashboardStats } from "#types/stats";

/** One thing to look at: a count, what it is, and the list that holds it. */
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
 * (get_dashboard_data_v2's `expiringSoon` counts 30 days; the card and this
 * row said two numbers until the 2026-12-12 audit). A zero is left out, so an
 * owner with nothing pending sees one "all clear" line, not three zeros.
 *
 * It took the place of the Quick Actions card (dashboard audit 2026-12-12):
 * its four "add" shortcuts were already the dock's and the command
 * palette's, so the dashboard's third column listed tasks, not news.
 */
function buildAttentionItems(
	stats: Pick<DashboardStats, "units" | "maintenance">,
	expiring: number,
	urgent: number,
): AttentionItem[] {
	const items: AttentionItem[] = [];
	const vacant = stats.units.vacant;
	if (vacant > 0) {
		items.push({
			id: "vacant-units",
			icon: DoorOpen,
			title: formatCount(vacant, "vacant unit"),
			detail: `${formatCount(stats.units.total, "unit")} in all`,
			href: "/units",
		});
	}
	const open = stats.maintenance.open;
	if (open > 0) {
		items.push({
			id: "open-maintenance",
			icon: Wrench,
			title: formatCount(open, "open request"),
			detail: urgent > 0 ? `${urgent} urgent` : null,
			href: "/maintenance",
		});
	}
	if (expiring > 0) {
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

export function NeedsAttentionCard({
	stats,
}: {
	stats: Pick<DashboardStats, "units" | "maintenance">;
}) {
	const today = useLocalToday();
	const { data: expiring = 0 } = useQuery(leaseQueries.expiringCount(today));
	// Open urgent requests, as the maintenance page's Urgent KPI counts them
	// (get_maintenance_stats: priority 'urgent', not completed or cancelled).
	// The dashboard payload's byPriority counts every request, closed ones
	// included, so it cannot say how many open ones are urgent.
	const { data: maintenance } = useQuery(maintenanceQueries.stats());
	const items = buildAttentionItems(stats, expiring, maintenance?.urgent ?? 0);

	return (
		<Card data-tour="needs-attention" data-testid="needs-attention">
			<CardHeader>
				<CardTitle>Needs attention</CardTitle>
				<CardDescription>What to look at next</CardDescription>
			</CardHeader>
			<CardContent>
				{items.length === 0 ? (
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
				)}
			</CardContent>
		</Card>
	);
}
