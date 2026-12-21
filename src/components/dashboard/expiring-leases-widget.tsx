"use client";

import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays } from "date-fns";
import { ChevronRight, Clock } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { RenewLeaseDialog } from "#components/leases/dialogs/renew-lease-dialog";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import type { ExpiringLeaseRow } from "#hooks/api/query-keys/expiring-leases-mapper";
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
	const { data, isLoading, isError } = useQuery(
		leaseQueries.expiringEnriched(today),
	);
	// The list stops at five; the count is the whole window's.
	const { data: total } = useQuery(leaseQueries.expiringCount(today));

	// The lease the Renew dialog opened on, kept while the dialog closes: its
	// row leaves the list as soon as the renewal refetches. `opened` keys the
	// dialog, so each open starts from that lease's current end date.
	const [renewal, setRenewal] = useState<{
		lease: ExpiringLeaseRow;
		opened: number;
	} | null>(null);
	const [renewOpen, setRenewOpen] = useState(false);
	const cardRef = useRef<HTMLDivElement>(null);
	const titleId = useId();
	const renewed = useRef(false);
	const openRenewal = (lease: ExpiringLeaseRow) => {
		renewed.current = false;
		setRenewal((last) => ({ lease, opened: (last?.opened ?? 0) + 1 }));
		setRenewOpen(true);
	};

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
	const inWindow = `in the next ${EXPIRING_LEASE_WINDOW_DAYS} days`;
	// The window's count is stated only once it is known and agrees with the
	// list (never fewer than the rows shown). Until then, or if it failed,
	// the card names the window and no number: the list stops at five, so
	// its length is not the total.
	const count =
		total !== undefined && total >= leases.length ? total : undefined;
	const description = isError
		? "Couldn't load leases ending soon."
		: leases.length === 0 && (count ?? 0) === 0
			? `No leases expiring ${inWindow}.`
			: count === undefined
				? `Leases expiring ${inWindow}, soonest first.`
				: `${formatCount(count, "lease")} expiring ${inWindow}${
						count > leases.length ? `; the soonest ${leases.length} below` : ""
					}.`;

	return (
		<>
			{/* tabIndex -1: where focus lands after a renewal, whose row (and its
			    Renew button) leaves the list. */}
			<Card
				ref={cardRef}
				role="region"
				aria-labelledby={titleId}
				tabIndex={-1}
				className="outline-none"
			>
				<CardHeader>
					<CardTitle id={titleId} className="flex items-center gap-2">
						<Clock className="size-4 text-warning-text" aria-hidden="true" />
						Leases expiring soon
					</CardTitle>
					<CardDescription>{description}</CardDescription>
				</CardHeader>
				<CardContent>
					{isError ? (
						<p className="mb-0 text-sm text-muted-foreground">
							<Link
								href="/leases"
								prefetch={false}
								className="font-medium text-primary-text underline-offset-4 hover:underline"
							>
								See your leases
							</Link>
						</p>
					) : leases.length === 0 ? (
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
									// "Unit A", as every other unit label reads (the join
									// returns the bare unit number).
									const unit = lease.unit_name
										? (formatUnitLabel(lease.unit_name) ?? lease.unit_name)
										: null;
									const who = `${lease.tenant_name ?? "Tenant"}${unit ? ` · ${unit}` : ""}`;
									const where = `${lease.property_name ?? "Property"} · ends ${formatDate(
										lease.end_date,
										{
											formatOptions: {
												month: "short",
												day: "numeric",
												year: "numeric",
												timeZone: "UTC",
											},
										},
									)}`;
									return (
										<li
											key={lease.id}
											className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3"
										>
											<Link
												href={`/leases/${lease.id}`}
												className="flex min-w-0 flex-1 basis-48 items-center justify-between gap-3 rounded-md -mx-2 px-2 py-1.5 transition-colors hover:bg-muted"
											>
												<div className="min-w-0 flex-1">
													{/* `title` shows a line the card truncates in full on
													    hover, as the portfolio's names do. */}
													<p
														className="mb-0 truncate text-sm font-medium text-foreground"
														title={who}
													>
														{who}
													</p>
													<p
														className="mb-0 truncate text-xs text-muted-foreground"
														title={where}
													>
														{where}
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
											<Button
												type="button"
												variant="outline"
												size="sm"
												aria-label={`Renew lease for ${lease.tenant_name ?? "Tenant"}${unit ? `, ${unit}` : ""}`}
												onClick={() => openRenewal(lease)}
											>
												Renew
											</Button>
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
			{renewal && (
				<RenewLeaseDialog
					key={renewal.opened}
					open={renewOpen}
					onOpenChange={setRenewOpen}
					lease={renewal.lease}
					onSuccess={() => {
						renewed.current = true;
					}}
					onCloseAutoFocus={(event) => {
						if (!renewed.current) return;
						event.preventDefault();
						cardRef.current?.focus();
					}}
				/>
			)}
		</>
	);
}
