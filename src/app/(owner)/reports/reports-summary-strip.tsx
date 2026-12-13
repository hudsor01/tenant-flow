"use client";

/**
 * The D-30 `/reports` hub summary strip.
 *
 * This is the ONLY data dependency on the hub index — the statement tiles
 * beside it are static markup, so a failure here can never take the directory
 * down with it.
 *
 * MONEY (Phase 55 D-00): the values are DOLLARS from the RPC, handed straight
 * to `formatCurrency` with `tabular-nums`. No scaling anywhere in this file —
 * a stray `* 100` caused a real 100x overstatement in v8.0.
 *
 * The first figure is rent due on leases that track rent, from the month
 * their tracking starts (get_collection_rate, 20261213164542), labelled so,
 * not "Scheduled": the dashboard's Scheduled Rent counts every active lease.
 *
 * D-18/D-30 (load-bearing): all three figures come from ONE
 * `get_collection_rate` payload, and Outstanding is `scheduled - collected`
 * from that SAME object. It must never be sourced from
 * `get_financial_overview.accounts_receivable`, which is a different,
 * lease-derived notion of outstanding — two derivations wearing one label is
 * exactly the failure D-18 forbids. Scheduled and Collected are never summed;
 * subtraction within one period is the defined complement of the collection
 * rate and is permitted.
 */

import { Banknote, CalendarClock, Clock, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import { useCollectionRate } from "#hooks/api/use-owner-dashboard-financial";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";

/** numeric(10,2) dust threshold: below half a cent nothing is still owed. */
const CENT_TOLERANCE = 0.005;

/**
 * Every figure in this strip is current-calendar-month. `useCollectionRate()`
 * omits `p_month` and sends the owner's local day as `p_today`, so
 * `get_collection_rate` resolves the owner's month from it.
 *
 * That scope MUST be visible. The strip sits directly above the Statements
 * group, whose own description reads "for a period you choose", and above
 * annual tiles (Tax Documents, Year-End) — so an unqualified "$2,000.00" next
 * to them reads as portfolio- or year-scope. The sibling surface on this exact
 * payload already discloses it (`collection-rate-kpi.tsx`: "Collected ÷
 * scheduled, this month"), and this component's own error copy says
 * "Couldn't load this month's collection figures". Only the success path was
 * silent.
 */
const PERIOD_LABEL = "this month";

/**
 * The strip's columns step on its own width, never the viewport's (66.2-39
 * fix round 4, Part 8d): one column until two tiles are 10.5rem wide, each
 * holding $1,234,567.00 (130.44px) in its 134px, then Outstanding under the
 * first two, all three in a row from where three are. The error state keeps
 * the same columns.
 */
const SUMMARY_GRID =
	"grid grid-cols-1 gap-4 @min-[22rem]/reports-summary:grid-cols-2 @min-[33.5rem]/reports-summary:grid-cols-3";

function MetricCard({
	icon: Icon,
	label,
	value,
	valueClassName,
	className,
}: {
	icon: LucideIcon;
	label: string;
	/** null while the payload is loading, which renders a skeleton instead. */
	value: string | null;
	// `| undefined` is required under `exactOptionalPropertyTypes`: the two
	// conditional tiles below pass `undefined` for the neutral default.
	valueClassName?: string | undefined;
	/** The tile's own classes: its span in the strip's grid. */
	className?: string | undefined;
}) {
	// The v4 Card pads itself (py-6) and CardContent pads its sides (px-6): a
	// 16px tile sets py-4 on the Card and px-4 here, not a v3 p-4 on top of
	// the Card's own padding. mb-0: the figure is the content's last child,
	// where the base `p` margin would stand under it (and make the loaded
	// tile 16px taller than its skeleton).
	return (
		<Card className={cn("py-4", className)}>
			<CardContent className="px-4">
				<div className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
					<Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
					{label}
				</div>
				{value === null ? (
					<Skeleton className="h-7 w-24" />
				) : (
					<p
						className={cn(
							"mb-0 whitespace-nowrap text-xl font-semibold tabular-nums leading-snug",
							valueClassName,
						)}
					>
						{/*
						 * Screen readers get the period on the figure itself; the
						 * visible caption is not adjacent enough in the a11y tree.
						 *
						 * Carried by sr-only text, NOT `aria-label` on this `<p>`.
						 * The implicit `paragraph` role prohibits `aria-label` and
						 * `aria-labelledby` (axe-core `prohibitedAttrs`), so an
						 * `aria-label` here is discarded by AT and the scoping never
						 * reaches the user it was added for. A unit test cannot catch
						 * that on its own: `getByLabelText` matches the raw attribute
						 * rather than computing an accessible name, so the prohibited
						 * version passed green.
						 */}
						<span className="sr-only">{`${label} ${PERIOD_LABEL}: ${value}`}</span>
						<span aria-hidden="true">{value}</span>
					</p>
				)}
			</CardContent>
		</Card>
	);
}

export function ReportsSummaryStrip() {
	const { data, isPending, isError } = useCollectionRate();

	if (isError || (!data && !isPending)) {
		return (
			<div
				className="@container/reports-summary"
				data-testid="reports-summary-strip"
			>
				<div className={SUMMARY_GRID}>
					<p className="mb-0 text-sm text-muted-foreground">
						Couldn&apos;t load this month&apos;s collection figures.
					</p>
				</div>
			</div>
		);
	}

	// Single-source rule: every figure below reads off this one payload.
	//
	// Clamped at zero because `scheduled` and `collected` are not drawn over the
	// same set of obligations. `get_collection_rate` sums `scheduled` from leases
	// overlapping the month, but sums `collected` from `rent_receipts.received_date`
	// within it — and a receipt's `charge_id` may point at a PRIOR month's charge.
	// So the ordinary late-payment flow (tenant skips January, pays both months on
	// Feb 5) makes February's collected exceed its scheduled, and the raw
	// difference goes negative. "Outstanding -$2,000.00" is not a smaller debt; it
	// is a claim that the owner owes the tenant, which is never what this figure
	// means. Nothing outstanding is the honest reading, and the overpayment is
	// still visible on the collection-rate KPI that reads the same payload.
	const outstanding = data ? Math.max(0, data.scheduled - data.collected) : 0;

	return (
		<div
			className="@container/reports-summary"
			data-testid="reports-summary-strip"
		>
			{/*
			 * Caption is the bare period and nothing else. An earlier draft
			 * prefixed it with a rent-facilitation verb phrase and tripped
			 * marketing-copy-landlord-only.test.ts, which bans that whole family
			 * of wording: TenantFlow facilitates no rent payment, so a caption
			 * implying the product moves money is a positioning violation, not a
			 * wording preference. Do NOT restate the banned phrases here to
			 * explain them — the scanner reads comments too, so documenting the
			 * rule in its own words would re-trip it.
			 */}
			<p className="mb-2 text-sm capitalize text-muted-foreground">
				{PERIOD_LABEL}
			</p>
			<div className={SUMMARY_GRID}>
				{/* "Due on tracked leases": get_collection_rate counts only leases
				    that track rent since the 2026-12-12 audit, so this is not the
				    dashboard's Scheduled Rent, which counts every active lease. */}
				<MetricCard
					icon={CalendarClock}
					label="Due on tracked leases"
					value={data ? formatCurrency(data.scheduled) : null}
				/>
				<MetricCard
					icon={Banknote}
					label="Collected"
					value={data ? formatCurrency(data.collected) : null}
					valueClassName={
						data && data.collected > 0 ? "text-success-text" : undefined
					}
				/>
				<MetricCard
					icon={Clock}
					label="Outstanding"
					className="@min-[22rem]/reports-summary:col-span-2 @min-[33.5rem]/reports-summary:col-span-1"
					value={data ? formatCurrency(outstanding) : null}
					valueClassName={
						data && outstanding > CENT_TOLERANCE
							? "text-warning-text"
							: undefined
					}
				/>
			</div>
		</div>
	);
}
