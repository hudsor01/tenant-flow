import { Calendar, CheckCircle, Clock, Receipt, UserCheck } from "lucide-react";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import { formatTimelineTime } from "#lib/formatters/timeline-time";
import type { TimelineEvent } from "#types/sections/maintenance";

function TimelineIcon({ type }: { type: TimelineEvent["type"] }) {
	switch (type) {
		case "completed":
			return <CheckCircle className="size-3.5" aria-hidden="true" />;
		case "scheduled":
			return <Calendar className="size-3.5" aria-hidden="true" />;
		case "assigned":
			return <UserCheck className="size-3.5" aria-hidden="true" />;
		case "expense_added":
			return <Receipt className="size-3.5" aria-hidden="true" />;
		default:
			return <Clock className="size-3.5" aria-hidden="true" />;
	}
}

interface TimelineCardProps {
	/**
	 * The request's events; undefined until its expenses and status history
	 * load, so a partial timeline never stands in for the whole one.
	 */
	timeline: TimelineEvent[] | undefined;
	/** A load failed with none loaded: say so, with Try again. */
	loadFailed: boolean;
	onRetry: () => void;
}

export function TimelineCard({
	timeline,
	loadFailed,
	onRetry,
}: TimelineCardProps) {
	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-base">Timeline</CardTitle>
			</CardHeader>
			<CardContent>
				{timeline === undefined ? (
					loadFailed ? (
						<div className="flex flex-wrap items-center gap-3">
							{/* Never a raw PostgREST string: handlePostgrestError logged it. */}
							<p className="mb-0 text-sm text-muted-foreground">
								Couldn't load the timeline.
							</p>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={onRetry}
							>
								Try again
							</Button>
						</div>
					) : (
						<div className="space-y-4">
							{[0, 1, 2].map((row) => (
								<Skeleton key={row} className="h-10 w-full" />
							))}
						</div>
					)
				) : timeline.length === 0 ? (
					<p className="mb-0 text-sm text-muted-foreground">No activity yet</p>
				) : (
					<div className="relative">
						<div className="absolute left-3 top-0 bottom-0 w-px bg-border" />
						<div className="space-y-4">
							{timeline.map((event) => (
								<div key={event.id} className="relative pl-8">
									<div
										className={`absolute left-0 size-6 rounded-full flex items-center justify-center ${
											event.type === "completed"
												? "bg-success/10 text-success-text"
												: "bg-primary/10 text-primary-text"
										}`}
									>
										<TimelineIcon type={event.type} />
									</div>
									<div>
										<p className="mb-0 font-medium text-sm">{event.title}</p>
										{event.description && (
											<p className="mb-0 text-xs text-muted-foreground">
												{event.description}
											</p>
										)}
										<p className="text-xs text-muted-foreground mt-1 mb-0">
											<time dateTime={event.timestamp}>
												{formatTimelineTime(event.timestamp)}
											</time>
										</p>
									</div>
								</div>
							))}
						</div>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
