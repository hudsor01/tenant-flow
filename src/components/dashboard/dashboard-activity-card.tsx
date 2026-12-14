"use client";

import {
	Activity,
	Building2,
	ChevronRight,
	FileText,
	FileUp,
	type LucideIcon,
	User,
	Wrench,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import { useDashboardActivity } from "#hooks/api/use-dashboard-hooks";
import { formatRelativeDateTime } from "#lib/formatters/date";
import type { ActivityItem } from "#types/activity";
import { activityHref, collapseActivity } from "./activity-feed";

// ACT-02 semantic type-icon palette (52-UI-SPEC "Semantic type-icon palette").
// Each entity type maps to a lucide glyph + an icon-chip utility (10% vivid
// background) whose companion `-text` glyph token is AA-safe in both themes.
// The `document -> FileUp` mapping is required: document-upload is one of the
// four launch activity events.
const ACTIVITY_ICONS: Record<
	string,
	{ icon: LucideIcon; chip: string; glyph: string }
> = {
	property: {
		icon: Building2,
		chip: "activity-property",
		glyph: "text-primary-text",
	},
	lease: { icon: FileText, chip: "activity-lease", glyph: "text-primary-text" },
	document: { icon: FileUp, chip: "icon-bg-info", glyph: "text-info-text" },
	maintenance: {
		icon: Wrench,
		chip: "activity-maintenance",
		glyph: "text-info-text",
	},
	maintenance_request: {
		icon: Wrench,
		chip: "activity-maintenance",
		glyph: "text-info-text",
	},
	tenant: { icon: User, chip: "activity-tenant", glyph: "text-warning-text" },
};

const FALLBACK_ICON = {
	icon: Activity,
	chip: "bg-muted",
	glyph: "text-muted-foreground",
};

function iconFor(entityType: string) {
	return ACTIVITY_ICONS[entityType] ?? FALLBACK_ICON;
}

/** Rows shown before "Show more" (the RPC returns at most ten). */
const ACTIVITY_PREVIEW_COUNT = 5;

// ACT-02 kept activity rows link-less, as pure audit, to set them apart from
// notification rows. The 2026-12-12 dashboard audit reversed that by the
// owner's decision: each row opens the record it names (activityHref). The
// other half of the contrast stays: no unread dot, count badge or read state.
//
// One line per row: the time sits at the row's end, so ten rows no longer
// stretch the card (and the expiring-leases card beside it) past a screen.
function ActivityRow({ item }: { item: ActivityItem }) {
	const { icon: Icon, chip, glyph } = iconFor(item.entityType);
	const timestamp = formatRelativeDateTime(item.created_at);
	const href = activityHref(item);

	const content = (
		<>
			<span
				className={`flex size-7 shrink-0 items-center justify-center rounded-md ${chip}`}
			>
				<Icon className={`size-3.5 ${glyph}`} aria-hidden="true" />
			</span>
			{/* `title` shows a line the row truncates in full on hover, as the
			    portfolio's names do. */}
			<span
				className="min-w-0 flex-1 truncate text-sm text-foreground"
				title={
					item.entityName ? `${item.action} · ${item.entityName}` : item.action
				}
			>
				{item.action}
				{item.entityName ? (
					<span className="text-muted-foreground"> · {item.entityName}</span>
				) : null}
			</span>
			{item.entityDeleted ? (
				<span className="shrink-0 text-xs text-muted-foreground">Deleted</span>
			) : null}
			{timestamp ? (
				<time
					dateTime={item.created_at}
					className="shrink-0 text-xs text-muted-foreground"
				>
					{timestamp}
				</time>
			) : null}
		</>
	);

	return (
		<li className="py-1">
			{href ? (
				<Link
					href={href}
					prefetch={false}
					className="-mx-2 flex items-center gap-3 rounded-md px-2 py-1 outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring"
				>
					{content}
					<ChevronRight
						className="size-4 shrink-0 text-muted-foreground"
						aria-hidden="true"
					/>
				</Link>
			) : (
				<div className="flex items-center gap-3 py-1">{content}</div>
			)}
		</li>
	);
}

export function DashboardActivityCard() {
	const { data, isLoading } = useDashboardActivity();
	const [expanded, setExpanded] = useState(false);
	const activity = collapseActivity(data ?? []);
	const hidden = activity.length - ACTIVITY_PREVIEW_COUNT;
	const shown = expanded ? activity : activity.slice(0, ACTIVITY_PREVIEW_COUNT);

	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Activity
						className="size-4 text-muted-foreground"
						aria-hidden="true"
					/>
					Recent activity
				</CardTitle>
				<CardDescription>
					Everything happening across your portfolio
				</CardDescription>
			</CardHeader>
			<CardContent>
				{isLoading ? (
					<div className="space-y-2">
						{Array.from({ length: 3 }).map((_, i) => (
							<Skeleton key={i} className="h-12 w-full" />
						))}
					</div>
				) : activity.length === 0 ? (
					<Empty className="border-none p-6">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<Activity aria-hidden="true" />
							</EmptyMedia>
							<EmptyTitle>No activity yet</EmptyTitle>
							<EmptyDescription className="mb-0">
								Your leases, edits, and uploads show up here as you work.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<>
						<ul className="mt-0 mb-0 divide-y divide-border pl-0 [&>li]:mb-0">
							{shown.map((item) => (
								<ActivityRow key={item.id} item={item} />
							))}
						</ul>
						{hidden > 0 ? (
							<Button
								type="button"
								variant="link"
								size="sm"
								className="mt-1 h-auto px-0 text-primary-text"
								aria-expanded={expanded}
								onClick={() => setExpanded((open) => !open)}
							>
								{expanded ? "Show less" : `Show ${hidden} more`}
							</Button>
						) : null}
					</>
				)}
			</CardContent>
		</Card>
	);
}
