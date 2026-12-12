"use client";

import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays } from "date-fns";
import { ChevronRight, Clock } from "lucide-react";
import Link from "next/link";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import {
	EXPIRING_LEASE_WINDOW_DAYS,
	leaseQueries,
} from "#hooks/api/query-keys/lease-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import { formatDate, parseLocalYmd } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";

function daysUntil(dateIso: string, today: string): number {
	return Math.max(
		0,
		differenceInCalendarDays(
			parseLocalYmd(dateIso) ?? new Date(dateIso),
			parseLocalYmd(today) ?? new Date(),
		),
	);
}

export function ExpiringLeasesWidget() {
	const today = useLocalToday();
	const { data, isLoading } = useQuery(leaseQueries.expiringEnriched(today));
	// The list stops at five; the count is the whole window's.
	const { data: total } = useQuery(leaseQueries.expiringCount(today));

	if (isLoading) {
		return (
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Clock className="size-4 text-warning-text" aria-hidden="true" />
						Leases expiring soon
					</CardTitle>
					<CardDescription>
						Next {EXPIRING_LEASE_WINDOW_DAYS} days
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-2">
					{Array.from({ length: 3 }).map((_, i) => (
						<Skeleton key={i} className="h-12 w-full" />
					))}
				</CardContent>
			</Card>
		);
	}

	const leases = data ?? [];
	const count = Math.max(total ?? 0, leases.length);
	const inWindow = `in the next ${EXPIRING_LEASE_WINDOW_DAYS} days`;

	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Clock className="size-4 text-warning-text" aria-hidden="true" />
					Leases expiring soon
				</CardTitle>
				<CardDescription>
					{count === 0
						? `No leases expiring ${inWindow}.`
						: `${formatCount(count, "lease")} expiring ${inWindow}${
								count > leases.length
									? `; the soonest ${leases.length} below`
									: ""
							}.`}
				</CardDescription>
			</CardHeader>
			<CardContent>
				{leases.length === 0 ? (
					<p className="mb-0 text-sm text-muted-foreground">
						You&apos;re all caught up. New reminders will appear here{" "}
						{EXPIRING_LEASE_WINDOW_DAYS} days before each lease ends.
					</p>
				) : (
					<>
						<ul className="divide-y divide-border pl-0 mt-0 mb-0 [&>li]:mb-0">
							{leases.map((lease) => {
								const days = daysUntil(lease.end_date, today);
								const urgent = days <= 7;
								return (
									<li key={lease.id} className="py-3">
										<Link
											href={`/leases/${lease.id}`}
											className="flex items-center justify-between gap-3 rounded-md -mx-2 px-2 py-1.5 transition-colors hover:bg-muted"
										>
											<div className="min-w-0 flex-1">
												<p className="mb-0 truncate text-sm font-medium text-foreground">
													{lease.tenant_name ?? "Tenant"}
													{/* "Unit A", as every other unit label reads (the
													    join returns the bare unit number). */}
													{lease.unit_name
														? ` · ${formatUnitLabel(lease.unit_name) ?? lease.unit_name}`
														: ""}
												</p>
												<p className="mb-0 truncate text-xs text-muted-foreground">
													{lease.property_name ?? "Property"} · ends{" "}
													{formatDate(lease.end_date, {
														formatOptions: {
															month: "short",
															day: "numeric",
															year: "numeric",
															timeZone: "UTC",
														},
													})}
												</p>
											</div>
											<div className="flex items-center gap-2 shrink-0">
												<span
													className={`text-xs font-semibold ${urgent ? "text-destructive-text" : "text-warning-text"}`}
												>
													{days} day{days === 1 ? "" : "s"}
												</span>
												<ChevronRight
													className="size-4 text-muted-foreground"
													aria-hidden="true"
												/>
											</div>
										</Link>
									</li>
								);
							})}
						</ul>
						<div className="pt-3">
							<Link
								href="/leases"
								className="text-sm font-medium text-primary-text hover:underline"
							>
								View all leases →
							</Link>
						</div>
					</>
				)}
			</CardContent>
		</Card>
	);
}
