import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "#lib/utils";

/**
 * shadcn new-york-v4 registry item `card` (local divergences are recorded in
 * the divergence register).
 *
 * QA 2026-11-28 S-05 (D9): Card is rounded-lg (12px), the surface radius
 * Stat and DialogContent draw, where it was rounded-md (8px) and a dashboard
 * mixed 8px and 12px surfaces side by side. Controls stay rounded-md.
 */

const cardVariants = cva(
	"bg-card text-card-foreground flex flex-col rounded-lg border",
	{
		variants: {
			variant: {
				default: "gap-6 py-6 shadow-sm",
				elevated: "gap-6 py-6 shadow-md",
				interactive:
					"gap-6 py-6 shadow-sm hover:shadow-md transition-shadow cursor-pointer",
				pricing:
					"h-full overflow-hidden border-border/60 bg-card/80 shadow-sm backdrop-blur transition-all ease-out hover:-translate-y-1 hover:shadow-md",
				pricingPopular:
					"h-full overflow-hidden border-border/60 bg-card/80 shadow-sm backdrop-blur transition-all ease-out hover:-translate-y-1 hover:shadow-md ring-2 ring-primary/70",
				stat: "group relative p-6 border-border/50 hover:border-primary/30 transition-all duration-300 hover:shadow-md",
			},
		},
		defaultVariants: {
			variant: "default",
		},
	},
);

function Card({
	className,
	variant,
	...props
}: ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
	return (
		<div
			data-slot="card"
			className={cn(cardVariants({ variant }), className)}
			{...props}
		/>
	);
}

function CardHeader({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="card-header"
			className={cn(
				"@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
				className,
			)}
			{...props}
		/>
	);
}

function CardTitle({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="card-title"
			className={cn("leading-none font-semibold", className)}
			{...props}
		/>
	);
}

function CardDescription({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="card-description"
			className={cn("text-muted-foreground text-sm", className)}
			{...props}
		/>
	);
}

function CardAction({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="card-action"
			className={cn(
				"col-start-2 row-span-2 row-start-1 self-start justify-self-end",
				className,
			)}
			{...props}
		/>
	);
}

function CardContent({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="card-content"
			className={cn("px-6", className)}
			{...props}
		/>
	);
}

function CardFooter({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="card-footer"
			className={cn("flex items-center px-6 [.border-t]:pt-6", className)}
			{...props}
		/>
	);
}

export {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
	cardVariants,
};
