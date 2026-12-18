/**
 * One figure tile of a ledger summary strip: an icon and a label over a large
 * tabular figure. Extracted from the per-lease balance strip so the rent
 * roll's totals strip shows its figures in the same tile (Phase 66.5 UI-25);
 * its 20px/700 figure is this primitive's, not a size either strip declares.
 */

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent } from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import { cn } from "#lib/utils";

export function MetricCard({
	icon: Icon,
	label,
	value,
	valueClassName,
	className,
	children,
}: {
	icon: LucideIcon;
	label: string;
	/** null while the summary is loading, which renders a skeleton instead. */
	value: string | null;
	valueClassName?: string;
	/** The tile's own classes: its span in the strip's grid. */
	className?: string;
	children?: ReactNode;
}) {
	// The v4 Card pads itself (py-6) and CardContent pads its sides (px-6): a
	// 16px tile sets py-4 on the Card and px-4 here, not a v3 p-4 on top of
	// the Card's own padding. mb-0: the figure is the content's last child,
	// where the base `p` margin would stand under it.
	return (
		<Card className={cn("py-4", className)}>
			<CardContent className="px-4">
				<div className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
					<Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
					{label}
					{children}
				</div>
				{value === null ? (
					<Skeleton className="h-7 w-24" />
				) : (
					<p
						className={cn(
							"mb-0 whitespace-nowrap text-xl font-semibold tabular-nums",
							valueClassName,
						)}
					>
						{value}
					</p>
				)}
			</CardContent>
		</Card>
	);
}
