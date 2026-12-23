"use client";

/**
 * How far each campaign, ad set and ad brought people, and how each week's
 * sign-ups did (phase 66.8, CAMP-02), and what each result cost (CAMP-03).
 */

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import { Skeleton } from "#components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import {
	adminCampaignQueries,
	type CampaignResultRow,
	type SignupWeek,
} from "#hooks/api/query-keys/admin-campaign-keys";
import { formatCount } from "#lib/formatters/count";
import { formatCurrency } from "#lib/utils/currency";
import { AdSpendImport, formatDay } from "./ad-spend-import";

const PERIODS = [4, 12, 24];

/** Below this many people a percentage says more than the count knows. */
const RATE_MIN_BASE = 20;

function CountCell({ count, of }: { count: number; of?: number }) {
	return (
		<TableCell className="text-right whitespace-nowrap tabular-nums">
			{count.toLocaleString()}
			{of !== undefined && of >= RATE_MIN_BASE ? (
				<span className="text-muted-foreground">
					{` (${Math.round((count / of) * 100)}%)`}
				</span>
			) : null}
		</TableCell>
	);
}

function NumberHeads({ labels }: { labels: string[] }) {
	return labels.map((label) => (
		<TableHead key={label} className="text-right">
			{label}
		</TableHead>
	));
}

/** A row's level, its own name and the class that sets it in. */
function rowName(row: CampaignResultRow): [string, string, string] {
	if (row.campaign === null) {
		return ["", "Everything", "font-medium text-foreground"];
	}
	if (row.adSet === null) {
		return row.campaign === ""
			? ["", "No campaign", "font-medium text-foreground"]
			: ["Campaign", row.campaign, "font-medium text-foreground"];
	}
	if (row.ad === null) {
		return ["Ad set", row.adSet || "not named", "pl-4 text-foreground"];
	}
	return ["Ad", row.ad || "not named", "pl-8 text-foreground"];
}

const rowKey = (row: CampaignResultRow) =>
	JSON.stringify([row.campaign, row.adSet, row.ad]);

function NameCell({ row }: { row: CampaignResultRow }) {
	const [level, name, className] = rowName(row);
	return (
		<TableCell className="min-w-64 whitespace-normal">
			<div className={className}>
				{level ? (
					<span className="font-normal text-muted-foreground">
						{`${level}: `}
					</span>
				) : null}
				<span className="wrap-anywhere">{name}</span>
			</div>
		</TableCell>
	);
}

function MoneyCell({ amount }: { amount: number | null }) {
	return (
		<TableCell className="text-right whitespace-nowrap tabular-nums">
			{amount === null ? (
				<span className="text-muted-foreground">None yet</span>
			) : (
				formatCurrency(amount)
			)}
		</TableCell>
	);
}

/** `spend` for each of `count`, or null when there is nobody to divide by. */
const costPer = (spend: number, count: number) =>
	count === 0 ? null : spend / count;

function CostTable({ rows }: { rows: CampaignResultRow[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Campaign, ad set and ad</TableHead>
					<NumberHeads
						labels={["Spent", "Per sign-up", "Per activated", "Per paying"]}
					/>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => (
					<TableRow key={rowKey(row)}>
						<NameCell row={row} />
						<MoneyCell amount={row.spend} />
						<MoneyCell amount={costPer(row.spend, row.signups)} />
						<MoneyCell amount={costPer(row.spend, row.activated)} />
						<MoneyCell amount={costPer(row.spend, row.paid)} />
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

function CampaignTable({ rows }: { rows: CampaignResultRow[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Campaign, ad set and ad</TableHead>
					<NumberHeads
						labels={[
							"Visits",
							"Sign-ups",
							"Confirmed",
							"Activated",
							"Paid",
							"Collected",
						]}
					/>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => {
					return (
						<TableRow key={rowKey(row)}>
							<NameCell row={row} />
							<CountCell count={row.visits} />
							<CountCell count={row.signups} />
							<CountCell count={row.confirmed} of={row.signups} />
							<CountCell count={row.activated} of={row.signups} />
							<CountCell count={row.paid} of={row.signups} />
							<TableCell className="text-right whitespace-nowrap tabular-nums">
								{formatCurrency(row.revenue)}
							</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}

function WeekTable({ weeks }: { weeks: SignupWeek[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Week of</TableHead>
					<NumberHeads
						labels={[
							"Sign-ups",
							"Confirmed",
							"Activated",
							"Trial over",
							"Paid",
							"Collected",
						]}
					/>
				</TableRow>
			</TableHeader>
			<TableBody>
				{weeks.map((week) => (
					<TableRow key={week.week}>
						<TableCell className="whitespace-nowrap text-foreground">
							{formatDay(week.week)}
						</TableCell>
						<CountCell count={week.signups} />
						<CountCell count={week.confirmed} of={week.signups} />
						<CountCell count={week.activated} of={week.signups} />
						<CountCell count={week.trialOver} />
						<CountCell count={week.paid} of={week.trialOver} />
						<TableCell className="text-right whitespace-nowrap tabular-nums">
							{formatCurrency(week.revenue)}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

export function CampaignResults() {
	const [period, setPeriod] = useState(12);
	const { data, isError, isFetching, refetch } = useQuery(
		adminCampaignQueries.results(period),
	);

	if (data === undefined) {
		if (isError) {
			return (
				<Empty>
					<EmptyHeader>
						<EmptyMedia>
							<AlertTriangle
								aria-hidden="true"
								className="size-6 text-destructive-text"
							/>
						</EmptyMedia>
						<EmptyTitle>Couldn't load campaign results.</EmptyTitle>
					</EmptyHeader>
					<EmptyContent>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => {
								void refetch();
							}}
						>
							Try again
						</Button>
					</EmptyContent>
				</Empty>
			);
		}
		return (
			<div className="space-y-2" aria-busy="true">
				<span className="sr-only">Loading campaign results</span>
				{[0, 1, 2].map((row) => (
					<Skeleton key={row} className="h-24 w-full" />
				))}
			</div>
		);
	}

	// The total's sign-ups include people no ad brought, so it has no cost each.
	const costed = data.rows.filter(
		(row) => row.campaign !== null && row.spend > 0,
	);

	return (
		<div className="space-y-8" aria-busy={isFetching}>
			<div className="space-y-2">
				<FieldLabel htmlFor="campaign-period">Period</FieldLabel>
				<NativeSelect
					id="campaign-period"
					value={period}
					onChange={(event) => setPeriod(Number(event.target.value))}
				>
					{PERIODS.map((weeks) => (
						<option key={weeks} value={weeks}>
							{`Last ${formatCount(weeks, "week")}`}
						</option>
					))}
				</NativeSelect>
			</div>

			<section aria-labelledby="campaign-results-heading" className="space-y-4">
				<div>
					<h3
						id="campaign-results-heading"
						className="text-lg font-semibold text-foreground"
					>
						By campaign
					</h3>
					<p className="mb-0 text-sm text-muted-foreground">
						A visit is one browser session that arrived by a campaign link,
						counted from December 23, 2026. Sign-ups go to the campaign that
						first brought them. Visits have no account, so the two are not
						matched person by person. A visit that came by two ads counts once
						in the totals.
					</p>
				</div>
				<div className="rounded-md border border-border bg-background">
					<CampaignTable rows={data.rows} />
				</div>
				{data.rowCount > data.rows.length ? (
					<p className="mb-0 text-sm text-muted-foreground">
						{`Showing the first ${data.rows.length} of ${formatCount(data.rowCount, "row")}, most sign-ups first.`}
					</p>
				) : null}
			</section>

			<section aria-labelledby="campaign-cost-heading" className="space-y-4">
				<div className="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h3
							id="campaign-cost-heading"
							className="text-lg font-semibold text-foreground"
						>
							Cost
						</h3>
						<p className="mb-0 text-sm text-muted-foreground">
							{data.spendThrough === null
								? "Import ad spend to see what each sign-up cost."
								: `Spend is imported through ${formatDay(data.spendThrough)}. Sign-ups after that day make the costs look lower than they are.`}
						</p>
					</div>
					<AdSpendImport />
				</div>
				{costed.length > 0 ? (
					<div className="rounded-md border border-border bg-background">
						<CostTable rows={costed} />
					</div>
				) : data.spendThrough !== null ? (
					<p className="mb-0 text-sm text-foreground">
						No spend in this period.
					</p>
				) : null}
			</section>

			<section aria-labelledby="signup-weeks-heading" className="space-y-4">
				<div>
					<h3
						id="signup-weeks-heading"
						className="text-lg font-semibold text-foreground"
					>
						By sign-up week
					</h3>
					<p className="mb-0 text-sm text-muted-foreground">
						Weeks start on Monday, Central time. Paid is measured against
						sign-ups whose trial is over.
					</p>
				</div>
				<div className="rounded-md border border-border bg-background">
					<WeekTable weeks={data.weeks} />
				</div>
			</section>

			<p className="mb-0 text-sm text-muted-foreground">
				{`Activated means they added a property and a lease. Collected leaves out sales tax and does not subtract refunds. Percentages appear once there are at least ${RATE_MIN_BASE} people to measure.`}
			</p>
		</div>
	);
}
