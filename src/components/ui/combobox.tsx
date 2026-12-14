/**
 * Dice UI combobox on `@diceui/combobox` (the new-york-v4 registry's combobox
 * is a different Base UI component and is not adopted).
 *
 * Local divergences (recorded in the divergence register):
 * - the Dice UI label, cancel, badge, loading, group and separator parts are
 *   removed (Phase 19 trim);
 * - ComboboxContent is bounded by the space the positioner measures around
 *   it (`--dice-available-height` and `--dice-available-width`) and the list
 *   scrolls, where the Dice UI source declares `max-h-fit overflow-hidden`:
 *   the lease wizard's property list opened 778px tall above its input at
 *   1280x800, 378px of it above the viewport, and 11 of its 24 options could
 *   not take a pointer (66.2-39 fix round 4, Part 5d);
 * - ComboboxContent is `w-max`, Floating UI's rule for a floating element
 *   placed by top/left: an absolute box's shrink-to-fit width is the room
 *   right of its left edge, so the list's width followed wherever it last
 *   sat. Opened at 480 and again at 320, it was 268px wide at x 51.63; after
 *   1280 to 390 with it open, 325px at x 65, where a page loaded at that
 *   width opens it at 0 and the viewport's width (66.2-39 fix round 4,
 *   Part 8f);
 * - the list has an id, and the input and the trigger point `aria-controls`
 *   at it: Dice UI 2.0.0 points both at an id it never gives the list, so
 *   axe failed the open combobox's `aria-controls`. The trigger is named
 *   ("Show options" unless its caller names it), where Dice UI's is a bare
 *   chevron button (axe `button-name`). The input and the list take their
 *   name from the caller's label through `aria-labelledby` (the trimmed Label
 *   part had named both; 66.2-39 fix round 4, Part 8h).
 * - `exactMatch` defaults to true (substring filtering), where Dice UI
 *   defaults to fuzzy matching (dashboard audit 2026-12-12).
 */
import * as ComboboxPrimitive from "@diceui/combobox";
import { Check, ChevronDown } from "lucide-react";
import { type ComponentProps, createContext, useContext, useId } from "react";

import { cn } from "#lib/utils";

/** The list's id, which the input and the trigger point `aria-controls` at. */
const ComboboxListIdContext = createContext<string | undefined>(undefined);

// Substring matching by default (dashboard audit 2026-12-12): Dice UI's
// default fuzzy filter keeps any item holding the typed letters in order, so
// "Pat" listed "Demo Christopher ... (demo.christopher.montgomery@...)"
// beside "Demo Pat Lee". A caller can still pass `exactMatch={false}`.
const Combobox = (({
	className,
	exactMatch = true,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Root>) => {
	const listId = useId();
	return (
		<ComboboxListIdContext value={listId}>
			<ComboboxPrimitive.Root
				data-slot="combobox"
				className={cn(className)}
				exactMatch={exactMatch}
				{...props}
			/>
		</ComboboxListIdContext>
	);
}) as ComboboxPrimitive.ComboboxRootComponentProps;

function ComboboxAnchor({
	className,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Anchor>) {
	return (
		<ComboboxPrimitive.Anchor
			data-slot="combobox-anchor"
			className={cn(
				// The height and focus ring of Input and SelectTrigger (h-11, an
				// opaque 3px ring-ring with a ring-coloured border): the anchor drew
				// h-9 and a 1px ring (QA 2026-11-29 F32).
				"relative flex h-11 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-1 shadow-xs transition-[color,box-shadow] dark:bg-input/30 data-focused:border-ring data-focused:ring-[3px] data-focused:ring-ring",
				// Error state, as InputGroup draws it: the anchor is the visible box
				// around the input that carries aria-invalid.
				"has-[input[aria-invalid=true]]:ring-destructive-text has-[input[aria-invalid=true]]:border-destructive",
				className,
			)}
			{...props}
		/>
	);
}

function ComboboxInput({
	className,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Input>) {
	const listId = useContext(ComboboxListIdContext);
	return (
		<ComboboxPrimitive.Input
			data-slot="combobox-input"
			aria-controls={listId}
			className={cn(
				"flex h-full min-h-0 w-full rounded-md bg-transparent text-base placeholder:text-muted-foreground focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
				className,
			)}
			{...props}
		/>
	);
}

function ComboboxTrigger({
	className,
	children,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Trigger>) {
	const listId = useContext(ComboboxListIdContext);
	return (
		<ComboboxPrimitive.Trigger
			data-slot="combobox-trigger"
			aria-controls={listId}
			aria-label="Show options"
			className={cn(
				"flex shrink-0 items-center justify-center rounded-r-md border-input bg-transparent text-muted-foreground transition-colors hover:text-foreground/80 focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
				className,
			)}
			{...props}
		>
			{children || <ChevronDown className="size-4" />}
		</ComboboxPrimitive.Trigger>
	);
}

function ComboboxContent({
	sideOffset = 6,
	className,
	children,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Content>) {
	const listId = useContext(ComboboxListIdContext);
	return (
		<ComboboxPrimitive.Portal>
			<ComboboxPrimitive.Content
				data-slot="combobox-content"
				id={listId}
				sideOffset={sideOffset}
				className={cn(
					"data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-50 max-h-(--dice-available-height) w-max max-w-(--dice-available-width) min-w-(--dice-anchor-width) origin-(--dice-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=closed]:animate-out data-[state=open]:animate-in",
					className,
				)}
				{...props}
			>
				{children}
			</ComboboxPrimitive.Content>
		</ComboboxPrimitive.Portal>
	);
}

function ComboboxEmpty({
	className,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Empty>) {
	return (
		<ComboboxPrimitive.Empty
			data-slot="combobox-empty"
			className={cn("py-6 text-center text-sm", className)}
			{...props}
		/>
	);
}

function ComboboxItem({
	className,
	children,
	outset,
	...props
}: ComponentProps<typeof ComboboxPrimitive.Item> & {
	outset?: boolean;
}) {
	return (
		<ComboboxPrimitive.Item
			data-slot="combobox-item"
			className={cn(
				"relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 text-sm outline-hidden data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-50",
				outset ? "pr-8 pl-2" : "pr-2 pl-8",
				className,
			)}
			{...props}
		>
			<ComboboxPrimitive.ItemIndicator
				className={cn(
					"absolute flex size-3.5 items-center justify-center",
					outset ? "right-2" : "left-2",
				)}
			>
				<Check className="size-4" />
			</ComboboxPrimitive.ItemIndicator>
			<ComboboxPrimitive.ItemText>{children}</ComboboxPrimitive.ItemText>
		</ComboboxPrimitive.Item>
	);
}

export {
	Combobox,
	ComboboxAnchor,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxTrigger,
};
