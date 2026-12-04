"use client";

/**
 * shadcn new-york-v4 registry item `select`.
 *
 * Local divergences (recorded in the divergence register):
 * - SelectTrigger keeps the select-trigger hook class that button-group's
 *   selectors key on;
 * - SelectTrigger data-[size=default]:h-11 and data-[size=sm]:h-11 instead of
 *   h-9 and h-8;
 * - SelectContent position defaults to popper instead of item-aligned;
 * - SelectTrigger children use [&>*]:truncate instead of upstream
 *   *:data-[slot=select-value]:line-clamp-1 / :flex / :items-center /
 *   :gap-2 (66.4-22): `display: flex` replaced the `-webkit-box` the clamp
 *   needs and left the text an anonymous flex item, out of text-overflow's
 *   reach, so a value wider than the trigger was cut mid-word with no
 *   ellipsis (/expenses' property filter: "QA Maple Court Apartment").
 *   Each child is a flex item of the trigger, so it is blockified, and
 *   truncate ends its overflowing line in an ellipsis;
 * - SelectGroup, SelectLabel and SelectSeparator (with their select-group,
 *   select-label and select-separator data-slots) removed;
 *   SelectScrollUpButton and SelectScrollDownButton stay as internal functions
 *   without an export;
 * - class token order in SelectTrigger, SelectContent and SelectItem kept as
 *   written locally (upstream re-sorted the same tokens);
 * - a focused item's icons (the selected check included) take
 *   text-accent-foreground through focus:[&_svg:not([class*='text-'])]: (they
 *   read 1.86:1 muted-foreground on the former emerald focus fill);
 * - a keyboard-focused item draws an inset 3px ring-ring: the neutral accent
 *   fill alone reads 1.14:1 light and 1.33:1 dark against the popover, under
 *   WCAG 1.4.11's 3:1 for a focus mark (QA 2026-11-29 Q1).
 *
 * Fix round 4, Part 5b (66.2-39; recorded in the divergence register):
 * - focus ring `ring-ring`, opaque, where upstream draws `ring-ring/50`: the
 *   half-alpha ring read 2.17-2.58:1 on the page, card and popover, under
 *   WCAG 1.4.11's 3:1;
 * - invalid focus ring `ring-destructive-text` where upstream draws
 *   `ring-destructive/20` (dark `/40`), which read 1.43:1.
 *
 * Fix round 4, Part 5d (66.2-39; recorded in the divergence register):
 * - SelectContent's width is bounded by the space Radix measures beside it
 *   (`--radix-select-content-available-width`), where upstream bounds only
 *   its height: /applications' "Filter by unit" list stood 414.4px wide at
 *   x=10 in a 390px viewport, its option labels running 34.4px off screen;
 * - SelectTrigger is capped at its container's width (`max-w-full`, with a
 *   definite `min-w-11` so the cap holds in grid and flex cells, where an
 *   automatic minimum would keep the text's width), where upstream's `w-fit`
 *   with `whitespace-nowrap` grows to the selected label: the Add Unit dialog
 *   of /properties/units (since folded into /units, QA 2026-11-29 F21) at 390
 *   drew its property trigger 285px wide in a 150px column, 94px past the
 *   viewport.
 */
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "#lib/utils";

function Select({ ...props }: ComponentProps<typeof SelectPrimitive.Root>) {
	return <SelectPrimitive.Root data-slot="select" {...props} />;
}

function SelectValue({
	...props
}: ComponentProps<typeof SelectPrimitive.Value>) {
	return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectTrigger({
	className,
	size = "default",
	children,
	...props
}: ComponentProps<typeof SelectPrimitive.Trigger> & {
	size?: "sm" | "default";
}) {
	return (
		<SelectPrimitive.Trigger
			data-slot="select-trigger"
			data-size={size}
			className={cn(
				"select-trigger border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*='text-'])]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring aria-invalid:ring-destructive-text aria-invalid:border-destructive dark:bg-input/30 dark:hover:bg-input/50 flex w-fit min-w-11 max-w-full items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-11 data-[size=sm]:h-11 [&>*]:truncate [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
		>
			{children}
			<SelectPrimitive.Icon asChild>
				<ChevronDownIcon className="size-4 opacity-50" />
			</SelectPrimitive.Icon>
		</SelectPrimitive.Trigger>
	);
}

function SelectContent({
	className,
	children,
	position = "popper",
	align = "center",
	...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Content
				data-slot="select-content"
				className={cn(
					"bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-50 max-h-(--radix-select-content-available-height) max-w-(--radix-select-content-available-width) min-w-[8rem] origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border shadow-md",
					position === "popper" &&
						"data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
					className,
				)}
				position={position}
				align={align}
				{...props}
			>
				<SelectScrollUpButton />
				<SelectPrimitive.Viewport
					className={cn(
						"p-1",
						position === "popper" &&
							"h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)] scroll-my-1",
					)}
				>
					{children}
				</SelectPrimitive.Viewport>
				<SelectScrollDownButton />
			</SelectPrimitive.Content>
		</SelectPrimitive.Portal>
	);
}

function SelectItem({
	className,
	children,
	...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
	return (
		<SelectPrimitive.Item
			data-slot="select-item"
			className={cn(
				"focus:bg-accent focus:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset [&_svg:not([class*='text-'])]:text-muted-foreground focus:[&_svg:not([class*='text-'])]:text-accent-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
				className,
			)}
			{...props}
		>
			<span
				data-slot="select-item-indicator"
				className="absolute right-2 flex size-3.5 items-center justify-center"
			>
				<SelectPrimitive.ItemIndicator>
					<CheckIcon className="size-4" />
				</SelectPrimitive.ItemIndicator>
			</span>
			<SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
		</SelectPrimitive.Item>
	);
}

function SelectScrollUpButton({
	className,
	...props
}: ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
	return (
		<SelectPrimitive.ScrollUpButton
			data-slot="select-scroll-up-button"
			className={cn(
				"flex cursor-default items-center justify-center py-1",
				className,
			)}
			{...props}
		>
			<ChevronUpIcon className="size-4" />
		</SelectPrimitive.ScrollUpButton>
	);
}

function SelectScrollDownButton({
	className,
	...props
}: ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
	return (
		<SelectPrimitive.ScrollDownButton
			data-slot="select-scroll-down-button"
			className={cn(
				"flex cursor-default items-center justify-center py-1",
				className,
			)}
			{...props}
		>
			<ChevronDownIcon className="size-4" />
		</SelectPrimitive.ScrollDownButton>
	);
}

export { Select, SelectContent, SelectItem, SelectTrigger, SelectValue };
