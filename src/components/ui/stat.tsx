import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "#lib/utils";

/**
 * A stat tile: the label and its indicator share the first row, and the value
 * spans the tile below them (66.2-39 fix round 4, Part 8c). The indicator used
 * to span the label and value rows, so a value had the tile's width less the
 * indicator's 48px, and a longer one pushed the indicator past the tile (owner
 * A's $7,500, 101.2px, in the overview's 126px tile at 1024 with the rail
 * expanded). A row of stats keeps every tile at least as wide as its longest
 * value: its columns step on the row's own width (a named container), never
 * the viewport's.
 *
 * Its rows pack at the top (content-start). A grid row stretches each tile to
 * the tallest in the row, and the default align-content spread that height
 * across the tile's own rows, so a tile without a description dropped its
 * value 10px below a neighbour's that had one (QA 2026-11-28, /properties).
 */
function Stat({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="stat"
			className={cn(
				"grid grid-cols-[minmax(0,1fr)_auto] content-start gap-x-4 gap-y-1 rounded-lg border bg-card p-4 text-card-foreground shadow-sm",
				"**:data-[slot=stat-label]:col-span-1 **:data-[slot=stat-value]:col-span-2",
				"**:data-[slot=stat-indicator]:col-start-2 **:data-[slot=stat-indicator]:row-start-1 **:data-[slot=stat-indicator]:self-start",
				"**:data-[slot=stat-description]:col-span-2 **:data-[slot=stat-separator]:col-span-2 **:data-[slot=stat-trend]:col-span-2",
				className,
			)}
			{...props}
		/>
	);
}

function StatLabel({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="stat-label"
			className={cn("font-medium text-muted-foreground text-sm", className)}
			{...props}
		/>
	);
}

const statIndicatorVariants = cva(
	"flex shrink-0 items-center justify-center [&_svg]:pointer-events-none",
	{
		variants: {
			variant: {
				default: "text-muted-foreground [&_svg:not([class*='size-'])]:size-5",
				icon: "size-8 rounded-md border [&_svg:not([class*='size-'])]:size-3.5",
				badge:
					"h-6 min-w-6 rounded-sm border px-1.5 font-medium text-xs [&_svg:not([class*='size-'])]:size-3",
				action:
					"size-8 cursor-pointer rounded-md transition-colors hover:bg-muted/50 [&_svg:not([class*='size-'])]:size-4",
			},
			color: {
				default: "bg-muted text-muted-foreground",
				primary: "border-primary/20 bg-primary/10 text-primary-text",
				success: "border-success/20 bg-success/10 text-success-text",
				info: "border-info/20 bg-info/10 text-info-text",
				warning: "border-warning/20 bg-warning/10 text-warning-text",
				error: "border-destructive/20 bg-destructive/10 text-destructive-text",
				destructive:
					"border-destructive/20 bg-destructive/10 text-destructive-text",
				muted: "bg-muted/50 text-muted-foreground border-muted",
			},
		},
		defaultVariants: {
			variant: "default",
			color: "default",
		},
	},
);

interface StatIndicatorProps
	extends Omit<ComponentProps<"div">, "color">,
		VariantProps<typeof statIndicatorVariants> {}

function StatIndicator({
	className,
	variant = "default",
	color = "default",
	...props
}: StatIndicatorProps) {
	return (
		<div
			data-slot="stat-indicator"
			data-variant={variant}
			data-color={color}
			className={cn(statIndicatorVariants({ variant, color, className }))}
			{...props}
		/>
	);
}

function StatValue({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="stat-value"
			className={cn(
				"typography-stat font-semibold whitespace-nowrap",
				className,
			)}
			{...props}
		/>
	);
}

function StatTrend({
	className,
	trend,
	...props
}: ComponentProps<"div"> & { trend?: "up" | "down" | "neutral" }) {
	return (
		<div
			data-slot="stat-trend"
			data-trend={trend}
			className={cn(
				"inline-flex items-center gap-1 font-medium text-xs [&_svg:not([class*='size-'])]:size-3 [&_svg]:pointer-events-none [&_svg]:shrink-0",
				{
					"text-success-text": trend === "up",
					"text-destructive-text": trend === "down",
					"text-muted-foreground": trend === "neutral" || !trend,
				},
				className,
			)}
			{...props}
		/>
	);
}

function StatDescription({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="stat-description"
			className={cn("text-muted-foreground text-xs", className)}
			{...props}
		/>
	);
}

export {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatTrend,
	StatValue,
};
