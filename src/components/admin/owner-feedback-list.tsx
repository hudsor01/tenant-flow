"use client";

/**
 * The admin's list of owner feedback (pre-campaign fix list P0-5), newest
 * first, one page at a time: who sent it, their plan, the campaign that
 * brought the account (its first touch) and the three answers in full.
 *
 * Read through `get_admin_owner_feedback`, which raises unless the caller is
 * an admin; the (admin) layout and the proxy gate the page before that.
 */

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, MessageSquareText } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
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
	adminFeedbackQueries,
	OWNER_FEEDBACK_PAGE_SIZE,
	type OwnerFeedbackRow,
} from "#hooks/api/query-keys/feedback-keys";
import { formatCount } from "#lib/formatters/count";

/** A timestamp in the admin's own time zone, or the fallback when it does not parse. */
function formatWhen(
	value: string | null,
	options: Intl.DateTimeFormatOptions,
	fallback: string,
): string {
	if (!value) return fallback;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return fallback;
	return date.toLocaleString(undefined, options);
}

const DAY_AND_TIME: Intl.DateTimeFormatOptions = {
	dateStyle: "medium",
	timeStyle: "short",
};
const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

/** The campaign cell's lines: campaign, ad set, ad and source, each only when saved. */
function campaignLines(row: OwnerFeedbackRow): Array<[string, string]> {
	const lines: Array<[string, string | null]> = [
		["Campaign", row.firstUtmCampaign],
		["Ad set", row.firstUtmTerm],
		["Ad", row.firstUtmContent],
		["Source", row.firstUtmSource],
	];
	return lines.flatMap(([label, value]) =>
		value === null || value.trim() === "" ? [] : [[label, value]],
	);
}

const ANSWERS = [
	["What do you like?", "liked"],
	["What don't you like?", "disliked"],
	["What would you change or add?", "wanted"],
] as const;

function FeedbackRow({ row }: { row: OwnerFeedbackRow }) {
	const campaign = campaignLines(row);
	return (
		<TableRow className="align-top">
			<TableCell className="align-top whitespace-nowrap text-muted-foreground">
				<time dateTime={row.createdAt}>
					{formatWhen(row.createdAt, DAY_AND_TIME, "Unknown date")}
				</time>
			</TableCell>
			<TableCell className="align-top">
				<div className="font-medium text-foreground">
					{row.ownerFullName ?? "No name"}
				</div>
				<div className="break-all text-muted-foreground">{row.ownerEmail}</div>
				<div className="text-xs text-muted-foreground">
					{`Signed up ${formatWhen(row.signedUpAt, DAY, "on an unknown date")}`}
				</div>
			</TableCell>
			<TableCell className="align-top">
				<div className="text-foreground">
					{row.subscriptionPlan ?? "No plan"}
				</div>
				<div className="text-muted-foreground">
					{row.subscriptionStatus ?? "No status"}
				</div>
				{row.subscriptionStatus === "trialing" && row.trialEndsAt ? (
					<div className="text-xs text-muted-foreground">
						{`Trial ends ${formatWhen(row.trialEndsAt, DAY, "on an unknown date")}`}
					</div>
				) : null}
			</TableCell>
			<TableCell className="align-top whitespace-nowrap">
				{row.rating === null ? (
					<span className="text-muted-foreground">No rating</span>
				) : (
					<span className="font-medium text-foreground">{`${row.rating} of 5`}</span>
				)}
			</TableCell>
			<TableCell className="align-top">
				{campaign.length === 0 ? (
					<span className="text-muted-foreground">No campaign</span>
				) : (
					<dl className="my-0 space-y-0.5">
						{campaign.map(([label, value]) => (
							<div key={label} className="flex gap-1.5">
								<dt className="shrink-0 text-muted-foreground">{`${label}:`}</dt>
								<dd className="my-0 ml-0 break-all text-foreground">{value}</dd>
							</div>
						))}
					</dl>
				)}
			</TableCell>
			<TableCell className="min-w-80 align-top">
				<dl className="my-0 space-y-3">
					{ANSWERS.map(([question, field]) => (
						<div key={field}>
							<dt className="text-xs font-medium text-muted-foreground">
								{question}
							</dt>
							{row[field] === null ? (
								<dd className="my-0 ml-0 text-muted-foreground">No answer</dd>
							) : (
								<dd className="my-0 ml-0 whitespace-pre-wrap wrap-break-word text-foreground">
									{row[field]}
								</dd>
							)}
						</div>
					))}
				</dl>
			</TableCell>
		</TableRow>
	);
}

export function OwnerFeedbackList() {
	const [page, setPage] = useState(0);
	const { data, isError, isPlaceholderData, isFetching, refetch } = useQuery(
		adminFeedbackQueries.page(page),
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
						{/* Never the raw PostgREST text: the queryFn's error is a
						    diagnostic for the logs. */}
						<EmptyTitle>Couldn't load feedback.</EmptyTitle>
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
				<span className="sr-only">Loading feedback</span>
				{[0, 1, 2].map((row) => (
					<Skeleton key={row} className="h-24 w-full" />
				))}
			</div>
		);
	}

	if (data.total === 0 && page === 0) {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyMedia>
						<MessageSquareText
							aria-hidden="true"
							className="size-6 text-muted-foreground"
						/>
					</EmptyMedia>
					<EmptyTitle>No feedback yet</EmptyTitle>
					<EmptyDescription className="mb-0">
						Answers appear here when an owner sends the feedback form.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	const pageCount = Math.max(
		1,
		Math.ceil(data.total / OWNER_FEEDBACK_PAGE_SIZE),
	);
	const isLastPage =
		data.rows.length === 0 ||
		(page + 1) * OWNER_FEEDBACK_PAGE_SIZE >= data.total;

	return (
		<div className="space-y-4">
			<p role="status" className="text-sm text-muted-foreground">
				{data.rows.length === 0
					? "No feedback on this page."
					: `${formatCount(data.total, "response")}, newest first`}
			</p>
			<div
				aria-busy={isFetching}
				className="rounded-md border border-border bg-background"
			>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Date</TableHead>
							<TableHead>Owner</TableHead>
							<TableHead>Plan</TableHead>
							<TableHead>Rating</TableHead>
							<TableHead>Campaign (first touch)</TableHead>
							<TableHead>Answers</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{data.rows.map((row) => (
							<FeedbackRow key={row.id} row={row} />
						))}
					</TableBody>
				</Table>
			</div>
			{pageCount > 1 || page > 0 ? (
				<nav
					aria-label="Feedback pages"
					className="flex items-center justify-between gap-4"
				>
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={page === 0}
						onClick={() => setPage((current) => Math.max(0, current - 1))}
					>
						Previous
					</Button>
					<span className="text-sm text-muted-foreground">
						{`Page ${page + 1} of ${Math.max(pageCount, page + 1)}`}
					</span>
					<Button
						type="button"
						variant="outline"
						size="sm"
						// While the next page loads the previous one stays on screen
						// (keepPreviousData): its last-page answer is not this page's.
						disabled={isLastPage || isPlaceholderData}
						onClick={() => setPage((current) => current + 1)}
					>
						Next
					</Button>
				</nav>
			) : null}
		</div>
	);
}
