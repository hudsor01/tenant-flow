"use client";

/**
 * Every sign-up and what became of it (phase 66.8, CAMP-01): the campaign
 * that first brought it, its steps, status and payments, filtered by
 * campaign. A name opens that account's timeline.
 */

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, Circle, UserPlus } from "lucide-react";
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
import { FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "#components/ui/sheet";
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
	ADMIN_LEADS_PAGE_SIZE,
	type AdminLead,
	adminLeadQueries,
	NO_CAMPAIGN,
} from "#hooks/api/query-keys/admin-lead-keys";
import { formatCount } from "#lib/formatters/count";
import { formatCurrency } from "#lib/utils/currency";
import { DAY, DAY_AND_TIME, formatWhen } from "./format-when";
import {
	isActivated,
	leadPaidTotal,
	leadPlanLabel,
	leadStatusLabel,
	leadTimeline,
	touchLines,
} from "./lead-timeline";

function Steps({ lead }: { lead: AdminLead }) {
	const steps: Array<[string, boolean]> = [
		["Email confirmed", lead.emailConfirmedAt !== null],
		["Property", lead.firstPropertyAt !== null],
		["Unit", lead.firstUnitAt !== null],
		["Lease", lead.firstLeaseAt !== null],
		["Rent tracking", lead.rentTracking],
	];
	return (
		<ul className="mt-0 mb-0 ml-0 flex list-none flex-col gap-0.5 pl-0 [&>li]:mb-0">
			{steps.map(([label, done]) => (
				<li
					key={label}
					className={
						done
							? "flex items-center gap-1.5 text-foreground"
							: "flex items-center gap-1.5 text-muted-foreground"
					}
				>
					{done ? (
						<Check aria-hidden="true" className="size-3.5 text-success" />
					) : (
						<Circle aria-hidden="true" className="size-3.5" />
					)}
					{label}
					<span className="sr-only">{done ? ", done" : ", not done"}</span>
				</li>
			))}
		</ul>
	);
}

function LeadRow({ lead, onOpen }: { lead: AdminLead; onOpen: () => void }) {
	const campaign = touchLines(lead.firstTouch);
	const paid = leadPaidTotal(lead);
	return (
		<TableRow>
			<TableCell className="min-w-52 align-top">
				<Button
					type="button"
					variant="link"
					className="h-auto flex-col items-start justify-start gap-0 p-0 text-left whitespace-normal"
					onClick={onOpen}
				>
					{lead.fullName?.trim() ? <span>{lead.fullName}</span> : null}
					<span
						className={
							lead.fullName?.trim()
								? "break-all font-normal text-muted-foreground"
								: "break-all"
						}
					>
						{lead.email}
					</span>
				</Button>
			</TableCell>
			<TableCell className="align-top whitespace-nowrap text-muted-foreground">
				{formatWhen(lead.signedUpAt, DAY, "Unknown date")}
			</TableCell>
			<TableCell className="min-w-64 align-top">
				{campaign.length === 0 ? (
					<span className="text-muted-foreground">No campaign</span>
				) : (
					<dl className="my-0 space-y-0.5">
						{campaign.map(([label, value]) => (
							<div key={label} className="flex gap-1.5">
								<dt className="shrink-0 text-muted-foreground">{`${label}:`}</dt>
								<dd className="my-0 ml-0 wrap-anywhere text-foreground">
									{value}
								</dd>
							</div>
						))}
					</dl>
				)}
			</TableCell>
			<TableCell className="align-top whitespace-nowrap">
				<div className="font-medium text-foreground">
					{isActivated(lead) ? "Activated" : "Not activated"}
				</div>
				<Steps lead={lead} />
			</TableCell>
			<TableCell className="align-top whitespace-nowrap">
				<div className="text-foreground">
					{leadStatusLabel(lead.subscriptionStatus)}
				</div>
				<div className="text-muted-foreground">
					{leadPlanLabel(lead.subscriptionPlan)}
				</div>
				{lead.subscriptionStatus === "trialing" && lead.trialEndsAt ? (
					<div className="text-xs text-muted-foreground">
						{`Trial ends ${formatWhen(lead.trialEndsAt, DAY, "on an unknown date")}`}
					</div>
				) : null}
			</TableCell>
			<TableCell className="align-top text-right whitespace-nowrap tabular-nums">
				<div className="text-foreground">{formatCurrency(paid)}</div>
				{lead.payments[0] ? (
					<div className="text-xs text-muted-foreground">
						{`First paid ${formatWhen(lead.payments[0].at, DAY, "on an unknown date")}`}
					</div>
				) : null}
			</TableCell>
		</TableRow>
	);
}

function LeadSheet({
	lead,
	onClose,
}: {
	lead: AdminLead | null;
	onClose: () => void;
}) {
	return (
		<Sheet open={lead !== null} onOpenChange={(open) => !open && onClose()}>
			<SheetContent className="overflow-y-auto">
				{lead ? (
					<>
						<SheetHeader className="pr-14">
							<SheetTitle className="wrap-break-word">
								{lead.fullName?.trim() || lead.email}
							</SheetTitle>
							<SheetDescription className="mb-0">
								What happened, oldest first. Actions before their first sign-in
								are not linked to an account.
							</SheetDescription>
						</SheetHeader>
						<ol className="mx-4 mt-0 mb-6 flex list-none flex-col gap-4 pl-0 [&>li]:mb-0">
							{leadTimeline(lead).map((entry, index) => (
								<li
									key={`${entry.at}-${index}`}
									className="border-l-2 border-border pl-3 text-sm"
								>
									<div className="text-foreground">{entry.label}</div>
									{entry.detail ? (
										<div className="wrap-anywhere text-muted-foreground">
											{entry.detail}
										</div>
									) : null}
									<time
										dateTime={entry.at}
										className="text-xs text-muted-foreground"
									>
										{formatWhen(entry.at, DAY_AND_TIME, "Unknown date")}
									</time>
								</li>
							))}
						</ol>
					</>
				) : null}
			</SheetContent>
		</Sheet>
	);
}

/** The select's value for everyone; a campaign's own value is its position. */
const EVERYONE = "all";

export function AdminLeads() {
	const [campaign, setCampaign] = useState<string | null>(null);
	const [page, setPage] = useState(0);
	const [open, setOpen] = useState<AdminLead | null>(null);
	const { data, isError, isPlaceholderData, isFetching, refetch } = useQuery(
		adminLeadQueries.page(campaign, page),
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
						<EmptyTitle>Couldn't load sign-ups.</EmptyTitle>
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
				<span className="sr-only">Loading sign-ups</span>
				{[0, 1, 2].map((row) => (
					<Skeleton key={row} className="h-24 w-full" />
				))}
			</div>
		);
	}

	if (data.campaigns.length === 0) {
		return (
			<Empty>
				<EmptyHeader>
					<EmptyMedia>
						<UserPlus
							aria-hidden="true"
							className="size-6 text-muted-foreground"
						/>
					</EmptyMedia>
					<EmptyTitle>No sign-ups yet</EmptyTitle>
					<EmptyDescription className="mb-0">
						Each new account appears here with the campaign that brought it.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	const everyone = data.campaigns.reduce((sum, c) => sum + c.signups, 0);
	const pageCount = Math.max(1, Math.ceil(data.total / ADMIN_LEADS_PAGE_SIZE));
	const selected = data.campaigns.findIndex((c) => c.name === campaign);

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="space-y-2">
					<FieldLabel htmlFor="lead-campaign">Campaign</FieldLabel>
					<NativeSelect
						id="lead-campaign"
						value={selected === -1 ? EVERYONE : String(selected)}
						onChange={(event) => {
							const choice = data.campaigns[Number(event.target.value)];
							setCampaign(choice ? choice.name : null);
							setPage(0);
						}}
					>
						<option value={EVERYONE}>{`All sign-ups (${everyone})`}</option>
						{data.campaigns.map((c, index) => (
							<option key={c.name} value={index}>
								{`${c.name === NO_CAMPAIGN ? "No campaign" : c.name} (${c.signups})`}
							</option>
						))}
					</NativeSelect>
				</div>
				<p role="status" className="mb-0 text-sm text-muted-foreground">
					{`${formatCount(data.total, "sign-up")}, newest first`}
				</p>
			</div>
			<div
				aria-busy={isFetching}
				className="rounded-md border border-border bg-background"
			>
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Account</TableHead>
							<TableHead>Signed up</TableHead>
							<TableHead>Campaign (first touch)</TableHead>
							<TableHead>Steps</TableHead>
							<TableHead>Status</TableHead>
							<TableHead className="text-right">Paid</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{data.leads.map((lead) => (
							<LeadRow
								key={lead.userId}
								lead={lead}
								onOpen={() => setOpen(lead)}
							/>
						))}
					</TableBody>
				</Table>
			</div>
			{pageCount > 1 || page > 0 ? (
				<nav
					aria-label="Sign-up pages"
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
						disabled={page + 1 >= pageCount || isPlaceholderData}
						onClick={() => setPage((current) => current + 1)}
					>
						Next
					</Button>
				</nav>
			) : null}
			<LeadSheet lead={open} onClose={() => setOpen(null)} />
		</div>
	);
}
