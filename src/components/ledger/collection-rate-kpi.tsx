"use client";

/**
 * Collection-rate KPI tile (LEDGER-08, D-08).
 *
 * The rate is `collected ÷ scheduled` for the current month, computed in SQL by
 * `get_collection_rate` from ledger actuals. This KPI was dropped in v2.0
 * because there was no honest data behind it; the rent ledger now supplies it.
 *
 * Two honesty rules are load-bearing here:
 *   1. An owner with nothing scheduled sees a real 0% plus a "start tracking"
 *      helper — never a hidden tile and never a fabricated number.
 *   2. The rate is the ONLY place scheduled and collected combine, and they
 *      combine as a ratio (D-07). Nothing on this surface sums them.
 *
 * MONEY (D-00): `rate` arrives from SQL as a 0-100 percentage already. It is
 * handed to `formatPercentage` untouched — no scaling anywhere in this file
 * (statically enforced by `rent-ledger-money.test.ts`).
 */

import Link from "next/link";
import { NumberTicker } from "#components/ui/number-ticker";
import { Skeleton } from "#components/ui/skeleton";
import {
	Stat,
	StatDescription,
	StatLabel,
	StatTrend,
	StatValue,
} from "#components/ui/stat";
import { useCollectionRate } from "#hooks/api/use-owner-dashboard-financial";
import { useReducedMotion } from "#hooks/use-reduced-motion";
import { cn } from "#lib/utils";
import { formatPercentage, getCollectionRateStatus } from "#lib/utils/currency";

interface CollectionRateKpiProps {
	/** The row's tile classes (the dashboard bento's `KPI_TILE_CLASS`). */
	className?: string | undefined;
}

/** Mirrors the dashboard bento's reduced-motion contract for animated values. */
function CollectionRateValue({ rate }: { rate: number }) {
	const reducedMotion = useReducedMotion();

	if (reducedMotion) {
		return (
			<span className="inline-block tabular-nums tracking-wider">
				{formatPercentage(rate)}
			</span>
		);
	}

	return (
		<>
			<NumberTicker
				value={rate}
				decimalPlaces={Number.isInteger(rate) ? 0 : 1}
				duration={800}
			/>
			<span aria-hidden="true">%</span>
		</>
	);
}

function CollectionRateSkeleton({ className }: CollectionRateKpiProps) {
	return (
		<div
			className={cn(
				"h-full rounded-lg border bg-card p-4 shadow-sm",
				className,
			)}
			role="presentation"
			data-testid="collection-rate-kpi-loading"
		>
			<div className="grid gap-2">
				<Skeleton className="h-4 w-24" />
				<Skeleton className="h-9 w-20" />
				<Skeleton className="h-3 w-44" />
			</div>
		</div>
	);
}

export function CollectionRateKpi({ className }: CollectionRateKpiProps) {
	const { data, isPending, isError } = useCollectionRate();

	if (isPending) return <CollectionRateSkeleton className={className} />;

	if (isError || !data) {
		return (
			<Stat
				className={cn("h-full", className)}
				data-testid="collection-rate-kpi"
			>
				<StatLabel>Collection rate</StatLabel>
				<StatValue className="text-base text-muted-foreground">
					Unavailable
				</StatValue>
				<StatDescription>
					Couldn&apos;t load the collection rate.
				</StatDescription>
			</Stat>
		);
	}

	// D-08: nothing scheduled means an honest 0%, not a hidden or invented tile.
	const hasLedgerData = data.scheduled > 0;
	const rate = hasLedgerData ? data.rate : 0;

	// The grade (a word: Excellent, Good, Fair, Poor) comes from the shared
	// helper; with no ledger data there is no performance to grade, so the tile
	// states none instead of scoring "Poor" at an owner who simply has not
	// started tracking yet. The helper's `icon` (placeholder label strings,
	// not glyphs) and `color` (vivid fill tokens) are never read: the tile
	// states the word in the muted body colour, where the bento tiles state
	// their change (QA 2026-11-29 F43: it was the row's only tile with an
	// icon). `collection-rate-kpi.test.tsx` asserts neither reaches the DOM.
	const grade = hasLedgerData ? getCollectionRateStatus(rate).status : null;

	return (
		<Stat
			className={cn("h-full transition-colors duration-200", className)}
			data-testid="collection-rate-kpi"
			// A generic div cannot be named, so the narrated label needs a role
			// that can (66.2-39).
			role="group"
			aria-label={
				grade
					? `Collection rate: ${formatPercentage(rate)}. ${grade}. Collected divided by rent due on tracked leases, this month.`
					: `Collection rate: ${formatPercentage(rate)}. No rent tracked yet.`
			}
		>
			<StatLabel>Collection rate</StatLabel>
			<StatValue>
				<CollectionRateValue rate={rate} />
			</StatValue>
			{grade ? (
				<StatTrend trend="neutral">
					<span>{grade}</span>
				</StatTrend>
			) : null}
			<StatDescription>
				{hasLedgerData
					? "Collected ÷ due on tracked leases, this month"
					: "Start tracking rent to see your collection rate"}
			</StatDescription>
			{/* The tile's next step (dashboard audit 2026-12-12: "0% Poor" with
			    no way on). Payments and tracking live on each lease's Ledger
			    tab, so the link opens the leases list; it is hidden once
			    everything scheduled is collected. */}
			{!hasLedgerData || data.collected < data.scheduled ? (
				<Link
					href="/leases"
					prefetch={false}
					className="col-span-full text-xs font-medium text-primary-text underline-offset-4 hover:underline"
				>
					{hasLedgerData ? "Record payments in Leases" : "Track rent in Leases"}
				</Link>
			) : null}
		</Stat>
	);
}
