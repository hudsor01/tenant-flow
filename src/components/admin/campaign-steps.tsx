"use client";

/**
 * Where campaign visits stop: how far each got in the sign-up form and what
 * kept the rest from finishing (phase 66.8, CAMP-05), and how each landing page
 * was left (CAMP-06).
 */

import { useQuery } from "@tanstack/react-query";
import { Button } from "#components/ui/button";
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
	type CampaignLanding,
	type CampaignStepRow,
	type CampaignStop,
} from "#hooks/api/query-keys/admin-campaign-keys";
import { formatCount } from "#lib/formatters/count";
import { CountCell, NumberHeads } from "./campaign-table-cells";

/** What the form still needed, by the names `useSignupSteps` records. */
const MISSING_LABELS: Record<string, string> = {
	Email: "Email missing or not valid",
	"Password length": "Password under 12 characters",
	Uppercase: "Password without a capital letter (no longer required)",
	Lowercase: "Password without a small letter (no longer required)",
	Number: "Password without a number (no longer required)",
	Symbol: "Password without a symbol (no longer required)",
};

function stopLabel({ kind, reason }: CampaignStop): string {
	if (kind === "failed") return `Sign-up failed after sending: ${reason}`;
	return MISSING_LABELS[reason] ?? reason;
}

function CampaignName({ campaign }: { campaign: string | null }) {
	if (campaign === null) return "Other visits";
	if (campaign === "") return "Link without a campaign name";
	return (
		<>
			<span className="font-normal text-muted-foreground">{"Campaign: "}</span>
			<span className="wrap-anywhere">{campaign}</span>
		</>
	);
}

function StepTable({ rows }: { rows: CampaignStepRow[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Campaign</TableHead>
					<NumberHeads
						labels={[
							"Visits",
							"Opened form",
							"Typed email",
							"Typed password",
							"Sent it",
							"Signed up",
						]}
					/>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => (
					<TableRow key={JSON.stringify(row.campaign)}>
						<TableCell className="min-w-64 whitespace-normal font-medium text-foreground">
							<CampaignName campaign={row.campaign} />
						</TableCell>
						{row.campaign === null ? (
							<TableCell className="text-right whitespace-nowrap text-muted-foreground">
								Not counted
							</TableCell>
						) : (
							<CountCell count={row.visits} />
						)}
						<CountCell count={row.opened} of={row.visits} />
						<CountCell count={row.email} of={row.visits} />
						<CountCell count={row.password} of={row.visits} />
						<CountCell count={row.sent} of={row.visits} />
						<CountCell count={row.completed} of={row.visits} />
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/** 75 as "1 min 15 sec". */
function formatSeconds(seconds: number): string {
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	if (minutes === 0) return `${rest} sec`;
	return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} sec`;
}

function MedianCell({ value }: { value: string | null }) {
	return (
		<TableCell className="text-right whitespace-nowrap tabular-nums">
			{value ?? <span className="text-muted-foreground">Unknown</span>}
		</TableCell>
	);
}

function LandingTable({ rows }: { rows: CampaignLanding[] }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Campaign and page</TableHead>
					<NumberHeads
						labels={[
							"Visits",
							"Opened another page",
							"Time on page",
							"Page seen",
						]}
					/>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => (
					<TableRow key={JSON.stringify([row.campaign, row.path])}>
						<TableCell className="min-w-64 whitespace-normal">
							<div className="font-medium text-foreground">
								<CampaignName campaign={row.campaign} />
							</div>
							<div className="wrap-anywhere text-muted-foreground">
								{row.path || "Page not recorded"}
							</div>
						</TableCell>
						<CountCell count={row.visits} />
						<CountCell count={row.movedOn} of={row.visits} />
						<MedianCell
							value={row.seconds === null ? null : formatSeconds(row.seconds)}
						/>
						<MedianCell
							value={row.scrolled === null ? null : `${row.scrolled}%`}
						/>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

export function CampaignSteps({ weeks }: { weeks: number }) {
	const { data, isError, isFetching, refetch } = useQuery(
		adminCampaignQueries.steps(weeks),
	);

	if (data === undefined) {
		return isError ? (
			<div className="flex flex-wrap items-center gap-4">
				<p className="mb-0 text-sm text-destructive-text">
					Couldn't load where visitors stop.
				</p>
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
			</div>
		) : (
			<div aria-busy="true">
				<span className="sr-only">Loading where visitors stop</span>
				<Skeleton className="h-24 w-full" />
			</div>
		);
	}

	return (
		<>
			<section
				aria-labelledby="campaign-steps-heading"
				aria-busy={isFetching}
				className="space-y-4"
			>
				<div>
					<h3
						id="campaign-steps-heading"
						className="text-lg font-semibold text-foreground"
					>
						Sign-up form steps
					</h3>
					<p className="mb-0 text-sm text-muted-foreground">
						How far each visit got. A visit counts in every step up to its last
						one. Typing is recorded from December 25, 2026. Someone who comes
						back later without the link counts under Other visits.
					</p>
				</div>
				{data.steps.length > 0 ? (
					<div className="rounded-md border border-border bg-background">
						<StepTable rows={data.steps} />
					</div>
				) : (
					<p className="mb-0 text-sm text-foreground">
						No visits in this period.
					</p>
				)}
				{data.stops.length > 0 ? (
					<div className="space-y-2">
						<h4 className="text-sm font-medium text-foreground">
							What stopped the visits that didn't sign up
						</h4>
						<ul className="m-0 list-disc pl-5 text-sm text-foreground [&>li]:mb-0">
							{data.stops.map((stop) => (
								<li key={`${stop.kind} ${stop.reason}`}>
									{`${stopLabel(stop)}: ${formatCount(stop.visits, "visit")}`}
								</li>
							))}
						</ul>
					</div>
				) : null}
			</section>

			<section
				aria-labelledby="campaign-landing-heading"
				aria-busy={isFetching}
				className="space-y-4"
			>
				<div>
					<h3
						id="campaign-landing-heading"
						className="text-lg font-semibold text-foreground"
					>
						Leaving the landing page
					</h3>
					<p className="mb-0 text-sm text-muted-foreground">
						Recorded from December 29, 2026, the first time a visitor leaves.
						Switching to another app or tab counts as leaving. Time and page
						seen are medians: half the visits were above, half below.
					</p>
				</div>
				{data.landings.length > 0 ? (
					<div className="rounded-md border border-border bg-background">
						<LandingTable rows={data.landings} />
					</div>
				) : (
					<p className="mb-0 text-sm text-foreground">
						Nothing recorded in this period.
					</p>
				)}
			</section>
		</>
	);
}
