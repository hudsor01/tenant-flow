import type { ReactNode } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import {
	formatRelativeDay,
	formatTimelineTime,
} from "#lib/formatters/timeline-time";
import { cn } from "#lib/utils";
import {
	getTimelineColor,
	getTimelineIcon,
	LEDGER_TIMELINE_LIMIT,
	type LeaseTimelineEvent,
} from "./lease-detail-utils";

interface LeaseTimelineTabProps {
	events: LeaseTimelineEvent[];
	/** More ledger events exist than the timeline shows. */
	ledgerCapped?: boolean;
	/** A source is still loading: a list sorted now would reorder when it lands. */
	isLoading?: boolean;
	/** The lease's lifecycle activity rows failed to load. */
	historyError?: boolean;
	/** The lease's ledger entries failed to load. */
	ledgerError?: boolean;
}

const NOTE_CLASS = "mt-4 mb-0 text-xs text-muted-foreground";
const SKELETON_ROWS = ["first", "second", "third"] as const;

export function LeaseTimelineTab({
	events,
	ledgerCapped = false,
	isLoading = false,
	historyError = false,
	ledgerError = false,
}: LeaseTimelineTabProps) {
	if (isLoading) {
		return (
			<TimelineCard>
				<div className="space-y-4">
					{SKELETON_ROWS.map((row) => (
						<div key={row} className="flex gap-4 pl-2">
							<Skeleton className="size-8 rounded-full" />
							<div>
								<Skeleton className="h-4 w-40" />
								<Skeleton className="mt-1 h-3 w-24" />
							</div>
						</div>
					))}
				</div>
			</TimelineCard>
		);
	}

	return (
		<TimelineCard>
			{events.length > 0 ? (
				<div className="relative">
					{/* Timeline line */}
					<div className="absolute left-4 top-0 bottom-0 w-px bg-border" />

					<div className="space-y-4">
						{events.map((event) => {
							const Icon = getTimelineIcon(event.type);
							const colorClass = getTimelineColor(event.type);

							return (
								<div key={event.id} className="relative flex gap-4 pl-2">
									{/* Icon: an opaque disc over the rail, so the rail stops at
									    its edge, with the event's tint on a layer inside it (a
									    tint alone lets the rail show through). */}
									<div className="relative z-10 w-8 h-8 rounded-full shrink-0 bg-card">
										<div
											className={cn(
												"flex items-center justify-center size-full rounded-full",
												colorClass,
											)}
										>
											<Icon className="size-4" aria-hidden="true" />
										</div>
									</div>

									{/* Content */}
									<div className="flex-1 min-w-0">
										<div className="flex items-baseline justify-between gap-2">
											<h4 className="mb-0 text-sm font-medium">
												{event.title}
											</h4>
											<span className="shrink-0 text-xs text-muted-foreground">
												{formatRelativeDay(event.timestamp)}
											</span>
										</div>
										{event.description && (
											<p className="mb-0 text-xs text-muted-foreground">
												{event.description}
											</p>
										)}
										<p className="mt-1 mb-0 text-xs text-muted-foreground">
											<time dateTime={event.timestamp}>
												{formatTimelineTime(event.timestamp)}
											</time>
										</p>
									</div>
								</div>
							);
						})}
					</div>
				</div>
			) : (
				<p className="mb-0 text-muted-foreground text-center py-6">
					No timeline events recorded yet
				</p>
			)}
			{/* A failed source leaves every other event in place and adds a fixed
			    note; handlePostgrestError already raised the one error message. */}
			{historyError && (
				<p className={NOTE_CLASS}>
					{"Couldn't load this lease's status history. Refresh to try again."}
				</p>
			)}
			{ledgerError && (
				<p className={NOTE_CLASS}>
					{"Couldn't load the ledger entries. Refresh to try again."}
				</p>
			)}
			{ledgerCapped && (
				<p className={NOTE_CLASS}>
					{`Showing the ${LEDGER_TIMELINE_LIMIT} most recent ledger events. The Ledger tab lists every entry.`}
				</p>
			)}
		</TimelineCard>
	);
}

/** The tab's card and header, around its list, empty state or skeleton. */
function TimelineCard({ children }: { children: ReactNode }) {
	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-base">Lease History</CardTitle>
				<CardDescription>
					Key events and milestones for this lease
				</CardDescription>
			</CardHeader>
			<CardContent>{children}</CardContent>
		</Card>
	);
}
