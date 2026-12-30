"use client";

/** The number cells and headings the campaigns page's tables share. */

import { TableCell, TableHead } from "#components/ui/table";

/** Below this many people a percentage says more than the count knows. */
export const RATE_MIN_BASE = 20;

export function CountCell({ count, of }: { count: number; of?: number }) {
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

export function NumberHeads({ labels }: { labels: string[] }) {
	return labels.map((label) => (
		<TableHead key={label} className="text-right">
			{label}
		</TableHead>
	));
}
