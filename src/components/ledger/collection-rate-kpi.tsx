"use client";

/**
 * Collection-rate KPI tile (LEDGER-08, D-08, fix list P0-2).
 *
 * The rate is `collected ÷ due` for the current month, the Rent Roll's own
 * figures: `get_collection_rate` reads `get_rent_roll`'s totals, so "due" is
 * the month's ledger lines on tracked leases (credits subtracting) and
 * "collected" what was paid toward them, each line counted up to its amount.
 * The SQL caps it from 0 to 100; the mapper refuses anything else.
 *
 * The states, checked in this order:
 *   1. No lease tracks rent this month: an honest 0% and the "start
 *      tracking" helper, never a hidden tile and never a grade.
 *   2. Fewer than 80% of the month's leases are tracked
 *      (`hasEnoughTrackedLeases`): the figure stays, but the chip says "Not
 *      enough data" instead of a grade, and the description says how many
 *      leases are tracked. One tracked lease of six must not grade a
 *      portfolio.
 *   3. Nothing is due on the tracked leases this month: no rate to show, so
 *      the value is the empty-value dash and the tile says so.
 *   4. Otherwise the grade (getCollectionRateStatus's word) beside the rate.
 *
 * The rate is the ONLY place due and collected combine, and they combine as
 * a ratio (D-07). Nothing on this surface sums them.
 *
 * MONEY (D-00): `rate` arrives from SQL as a 0-100 percentage already. It is
 * handed to `formatPercentage` untouched, with no scaling anywhere in this
 * file (statically enforced by `rent-ledger-money.test.ts`).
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
import { formatCount } from "#lib/formatters/count";
import { hasEnoughTrackedLeases } from "#lib/ledger/collection-coverage";
import { cn } from "#lib/utils";
import { formatPercentage, getCollectionRateStatus } from "#lib/utils/currency";

interface CollectionRateKpiProps {
	/** The row's tile classes (the dashboard bento's `KPI_TILE_CLASS`). */
	className?: string | undefined;
}

/**
 * The count-up's length. A capture taken mid-count shows a figure the owner
 * never has (fix list P2-11: "74.9%"); a short count leaves a short window.
 * Reduced motion skips it altogether.
 */
const COUNT_UP_MS = 400;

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
				duration={COUNT_UP_MS}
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

	const { trackedLeases, untrackedLeases } = data;
	const tracking = trackedLeases > 0;
	const enoughData = hasEnoughTrackedLeases(trackedLeases, untrackedLeases);
	const due = data.scheduled > 0;
	// D-08: nothing tracked is an honest 0%, not a hidden or invented tile.
	const rate = due ? data.rate : 0;
	const coverage = `Rent tracked on ${trackedLeases} of ${formatCount(trackedLeases + untrackedLeases, "lease")} this month`;

	// The grade (a word: Excellent, Good, Fair, Poor) comes from the shared
	// helper, and only when the rate stands for the portfolio: rent tracked on
	// enough of the month's leases, and something due. Otherwise the chip says
	// "Not enough data" (too few tracked) or nothing. The helper's `icon`
	// (placeholder label strings, not glyphs) and `color` (vivid fill tokens)
	// are never read: the tile states the word in the muted body colour,
	// where the bento tiles state their change (QA 2026-11-29 F43).
	// `collection-rate-kpi.test.tsx` asserts neither reaches the DOM.
	const chip = !tracking
		? null
		: !enoughData
			? "Not enough data"
			: due
				? getCollectionRateStatus(rate).status
				: null;

	const shownRate = due ? formatPercentage(rate) : null;
	const ariaLabel = !tracking
		? `Collection rate: ${formatPercentage(0)}. No rent tracked yet.`
		: !enoughData
			? `Collection rate: ${shownRate ?? "no rent due"}. Not enough data: rent is tracked on ${trackedLeases} of ${formatCount(trackedLeases + untrackedLeases, "lease")} this month.`
			: due
				? `Collection rate: ${shownRate}. ${chip}. Collected divided by rent due on tracked leases, this month.`
				: "Collection rate: no rent due on tracked leases this month.";

	const description = !tracking
		? "Start tracking rent to see your collection rate"
		: !enoughData
			? coverage
			: due
				? "Collected ÷ due on tracked leases, this month"
				: "No rent due on tracked leases this month";

	// The tile's next step (dashboard audit 2026-12-12: "0% Poor" with no way
	// on). Payments and tracking live on each lease's Ledger tab, so the link
	// opens the leases list: to start tracking (none or too few leases
	// tracked), or to record payments while something due is unpaid.
	const link =
		!tracking || !enoughData
			? "Track rent in Leases"
			: due && data.collected < data.scheduled
				? "Record payments in Leases"
				: null;

	return (
		<Stat
			className={cn("h-full transition-colors duration-200", className)}
			data-testid="collection-rate-kpi"
			// A generic div cannot be named, so the narrated label needs a role
			// that can (66.2-39).
			role="group"
			aria-label={ariaLabel}
		>
			<StatLabel>Collection rate</StatLabel>
			<StatValue className={cn(tracking && !due && "text-muted-foreground")}>
				{tracking && !due ? (
					// The empty-value dash, as the portfolio table writes one; the
					// group's label carries the words.
					<span aria-hidden="true">—</span>
				) : (
					<CollectionRateValue rate={rate} />
				)}
			</StatValue>
			{chip ? (
				<StatTrend trend="neutral">
					<span>{chip}</span>
				</StatTrend>
			) : null}
			<StatDescription>{description}</StatDescription>
			{link ? (
				<Link
					href="/leases"
					prefetch={false}
					className="col-span-full text-xs font-medium text-primary-text underline-offset-4 hover:underline"
				>
					{link}
				</Link>
			) : null}
		</Stat>
	);
}
