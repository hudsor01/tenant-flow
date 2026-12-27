"use client";

/**
 * A tenant's communication history (phase 67, COMMS-03): what the owner
 * logged, the emails sent from here, and the late notices emailed from a
 * lease's ledger, newest first. The owner's own record; the tenant never
 * sees it.
 */

import { useQuery } from "@tanstack/react-query";
import {
	FileText,
	type LucideIcon,
	Mail,
	MessageSquare,
	MessagesSquare,
	Phone,
	Plus,
	StickyNote,
	Trash2,
	Users,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import {
	HISTORY_PAGE_SIZE,
	type TenantCommunication,
	tenantCommunicationQueries,
} from "#hooks/api/query-keys/tenant-communication-keys";
import { useDeleteCommunicationMutation } from "#hooks/api/use-tenant-communications";
import { formatDate } from "#lib/formatters/date";
import { channelLabel } from "./communication-labels";
import { EmailTenantDialog } from "./email-tenant-dialog";
import { LogCommunicationDialog } from "./log-communication-dialog";

const CHANNEL_ICONS: Record<string, LucideIcon> = {
	call: Phone,
	text: MessageSquare,
	in_person: Users,
	email: Mail,
	letter: FileText,
	note: StickyNote,
};

function entryTitle(entry: TenantCommunication): string {
	if (entry.source !== "late_notice") {
		return entry.subject ?? channelLabel(entry.channel);
	}
	const month = formatDate(entry.periodMonth, {
		formatOptions: { month: "long", year: "numeric" },
	});
	return month ? `Rent notice for ${month}` : "Rent notice";
}

function entryMoment(entry: TenantCommunication): string {
	return formatDate(entry.occurredAt, {
		formatOptions: {
			month: "short",
			day: "numeric",
			year: "numeric",
			hour: "numeric",
			minute: "2-digit",
		},
	});
}

interface CommunicationsSectionProps {
	tenantId: string;
	tenantName: string;
	tenantEmail: string | null;
}

export function CommunicationsSection({
	tenantId,
	tenantName,
	tenantEmail,
}: CommunicationsSectionProps) {
	const [limit, setLimit] = useState(HISTORY_PAGE_SIZE);
	const [open, setOpen] = useState<"log" | "email" | null>(null);
	const [toDelete, setToDelete] = useState<TenantCommunication | null>(null);
	const history = useQuery(tenantCommunicationQueries.history(tenantId, limit));
	const remove = useDeleteCommunicationMutation();

	const entries = history.data?.entries ?? [];
	const total = history.data?.total ?? 0;

	return (
		<Card>
			<CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
				<div className="space-y-1.5">
					<CardTitle>Communication history</CardTitle>
					<CardDescription className="mb-0">
						Your own record of calls, notes and emails. Your tenant can&apos;t
						see this list.
					</CardDescription>
				</div>
				<div className="flex flex-wrap gap-2 sm:shrink-0 sm:flex-nowrap">
					{tenantEmail ? (
						<Button variant="outline" onClick={() => setOpen("email")}>
							<Mail aria-hidden="true" className="size-4" />
							Email tenant
						</Button>
					) : null}
					<Button variant="outline" onClick={() => setOpen("log")}>
						<Plus aria-hidden="true" className="size-4" />
						Log a call or note
					</Button>
				</div>
			</CardHeader>
			<CardContent>
				{history.isPending ? (
					<Skeleton className="h-32 w-full" />
				) : history.isError ? (
					<div className="flex flex-wrap items-center gap-3" role="alert">
						<p className="mb-0 text-sm text-muted-foreground">
							We couldn&apos;t load this history.
						</p>
						<Button
							variant="outline"
							size="sm"
							onClick={() => void history.refetch()}
						>
							Try again
						</Button>
					</div>
				) : entries.length === 0 ? (
					<Empty>
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<MessagesSquare aria-hidden="true" />
							</EmptyMedia>
							<EmptyTitle>Nothing logged yet</EmptyTitle>
							<EmptyDescription className="mb-0">
								Log a call or note with {tenantName}, and it stays here with its
								date and time.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<ul className="m-0 flex list-none flex-col divide-y pl-0 [&>li]:mb-0">
						{entries.map((entry) => (
							<HistoryEntry
								key={entry.id}
								entry={entry}
								onDelete={() => setToDelete(entry)}
							/>
						))}
					</ul>
				)}
				{total > entries.length && entries.length > 0 ? (
					<Button
						variant="outline"
						className="mt-4"
						disabled={history.isFetching}
						onClick={() => setLimit((shown) => shown + HISTORY_PAGE_SIZE)}
					>
						Show more
					</Button>
				) : null}
			</CardContent>

			<LogCommunicationDialog
				tenantId={tenantId}
				tenantName={tenantName}
				open={open === "log"}
				onOpenChange={(next) => setOpen(next ? "log" : null)}
			/>
			{tenantEmail ? (
				<EmailTenantDialog
					tenantId={tenantId}
					tenantName={tenantName}
					tenantEmail={tenantEmail}
					open={open === "email"}
					onOpenChange={(next) => setOpen(next ? "email" : null)}
				/>
			) : null}
			<ConfirmDialog
				open={toDelete !== null}
				onOpenChange={(next) => {
					if (!next) setToDelete(null);
				}}
				title="Delete this entry?"
				description="It is removed from the history for good."
				confirmText="Delete"
				loading={remove.isPending}
				onConfirm={() => {
					if (!toDelete) return;
					remove.mutate(toDelete.id, { onSettled: () => setToDelete(null) });
				}}
			/>
		</Card>
	);
}

function HistoryEntry({
	entry,
	onDelete,
}: {
	entry: TenantCommunication;
	onDelete: () => void;
}) {
	const Icon = CHANNEL_ICONS[entry.channel] ?? StickyNote;
	const title = entryTitle(entry);
	const moment = entryMoment(entry);
	const loggedByHand =
		entry.source === "communication" && entry.emailStatus === null;
	const kind = title === channelLabel(entry.channel) ? null : "Email";
	return (
		<li className="flex gap-3 py-4 first:pt-0 last:pb-0">
			<Icon
				aria-hidden="true"
				className="mt-0.5 size-4 shrink-0 text-muted-foreground"
			/>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<span className="font-medium wrap-anywhere">{title}</span>
					{entry.emailStatus === "failed" ? (
						<Badge variant="destructive">Not sent</Badge>
					) : entry.emailStatus === "pending" ? (
						<Badge variant="secondary">Not confirmed</Badge>
					) : null}
				</div>
				<p className="mb-0 text-sm text-muted-foreground wrap-anywhere">
					{[kind, moment, entry.sentTo ? `To ${entry.sentTo}` : null]
						.filter(Boolean)
						.join(" · ")}
				</p>
				{entry.body ? (
					<p className="mb-0 mt-2 whitespace-pre-wrap text-sm wrap-anywhere">
						{entry.body}
					</p>
				) : null}
			</div>
			{loggedByHand ? (
				<Button
					variant="ghost"
					size="icon"
					className="shrink-0"
					aria-label={`Delete ${title.toLowerCase()} from ${moment}`}
					onClick={onDelete}
				>
					<Trash2 aria-hidden="true" className="size-4" />
				</Button>
			) : null}
		</li>
	);
}
