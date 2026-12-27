"use client";

/**
 * The dashboard's key dates across every property (phase 69, COMPLY-01):
 * overdue ones and those inside the window, soonest first. An owner with none
 * sees no card.
 */

import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	KEY_DATE_WINDOW_DAYS,
	propertyKeyDateQueries,
} from "#hooks/api/query-keys/property-key-date-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { dueIn, keyDateName } from "./key-date-labels";

/** Rows shown before "Show all". */
const COLLAPSED_ROWS = 5;

export function UpcomingKeyDatesCard() {
	const today = useLocalToday();
	const titleId = useId();
	const [expanded, setExpanded] = useState(false);
	const { data } = useQuery(propertyKeyDateQueries.upcoming(today));
	if (!data || data.rows.length === 0) return null;

	const { rows, total } = data;
	const overdue = rows.filter((row) => row.due_date < today).length;
	const shown = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
	const description = [
		total > overdue
			? `${formatCount(total - overdue, "date")} due in the next ${formatCount(KEY_DATE_WINDOW_DAYS, "day")}`
			: null,
		overdue > 0 ? `${overdue} overdue` : null,
	]
		.filter(Boolean)
		.join(", ");

	return (
		<Card role="region" aria-labelledby={titleId}>
			<CardHeader>
				<CardTitle id={titleId} className="flex items-center gap-2">
					<CalendarClock
						className="size-4 text-warning-text"
						aria-hidden="true"
					/>
					Upcoming key dates
				</CardTitle>
				<CardDescription>{description}.</CardDescription>
			</CardHeader>
			<CardContent>
				<ul className="m-0 divide-y divide-border pl-0 [&>li]:mb-0">
					{shown.map((row) => {
						const due = dueIn(row.due_date, today);
						const name = keyDateName(row);
						const where = `${row.property_name} · due ${formatDate(row.due_date)}`;
						return (
							<li key={row.id} className="py-1">
								<Link
									href={`/properties/${row.property_id}`}
									className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 transition-colors hover:bg-muted"
								>
									<div className="min-w-0 flex-1">
										<p
											className="mb-0 truncate text-sm font-medium text-foreground"
											title={name}
										>
											{name}
										</p>
										<p className="mb-0 text-xs text-muted-foreground wrap-anywhere">
											{where}
										</p>
									</div>
									<span
										className={`shrink-0 text-xs font-semibold ${due.tone}`}
									>
										{due.text}
									</span>
									<ChevronRight
										className="size-4 shrink-0 text-muted-foreground"
										aria-hidden="true"
									/>
								</Link>
							</li>
						);
					})}
				</ul>
				{rows.length > COLLAPSED_ROWS ? (
					<Button
						variant="outline"
						size="sm"
						className="mt-3"
						aria-expanded={expanded}
						onClick={() => setExpanded((value) => !value)}
					>
						{expanded ? "Show fewer" : `Show all ${rows.length}`}
					</Button>
				) : null}
				{expanded && total > rows.length ? (
					<p className="mb-0 mt-3 text-sm text-muted-foreground">
						Showing the first {rows.length} of {total}. The rest are on each
						property&apos;s page.
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}
