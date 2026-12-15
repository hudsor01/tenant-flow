"use client";

/**
 * shadcn new-york-v4 registry item `alert-dialog` (other local divergences are
 * recorded in the divergence register).
 *
 * Fix round 4, Part 5d (66.2-39; recorded in the divergence register):
 * - AlertDialogContent declares its one column (`grid-cols-1`, a minmax(0, 1fr)
 *   track), where upstream leaves the grid's implicit auto track: content
 *   wider than the dialog widened that track past the dialog's max-width.
 *   At 390x844 the bulk-import dialog's data preview table drew the stepper
 *   and the Back / Import buttons 564px wide in a 308px body, the dialog
 *   scrolling sideways; now each row is the dialog's width and the preview
 *   table scrolls in its own wrapper.
 *
 * Fix round 4, Part 8e (66.2-39; recorded in the divergence register):
 * - AlertDialogContent is at most the viewport's height less 2rem and scrolls inside
 *   (`max-h-[calc(100dvh-2rem)] overflow-y-auto`), where upstream sets no
 *   bound: centered on a fixed position with the page's scroll locked, a
 *   taller dialog had no way to reach its ends (at 320x900 the record
 *   receipt dialog was 917.56px, 8.78px past the top and the bottom).
 *
 * QA 2026-11-28 C-01 (recorded in the divergence register):
 * - AlertDialogContent returns focus to the element that opened it
 *   (useOverlayFocusReturn), as DialogContent does: Radix returns focus only
 *   to an AlertDialogTrigger, so a confirm opened from state (a row action,
 *   a menu item) dropped focus to <body> on close. A deleted row's opener
 *   falls back to the optional `returnFocusTo` ref.
 */
import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import type { ComponentProps, RefObject } from "react";
import { Button } from "#components/ui/button";
import { useOverlayFocusReturn } from "#hooks/use-overlay-focus-return";
import { cn } from "#lib/utils";

function AlertDialog({
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Root>) {
	return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

function AlertDialogTrigger({
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Trigger>) {
	return (
		<AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
	);
}

function AlertDialogPortal({
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Portal>) {
	return (
		<AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />
	);
}

function AlertDialogOverlay({
	className,
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
	return (
		<AlertDialogPrimitive.Overlay
			data-slot="alert-dialog-overlay"
			className={cn(
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
				className,
			)}
			{...props}
		/>
	);
}

function AlertDialogContent({
	className,
	onOpenAutoFocus,
	onCloseAutoFocus,
	onFocus,
	returnFocusTo,
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Content> & {
	/** Focus target on close when the opener is no longer in the document. */
	returnFocusTo?: RefObject<HTMLElement | null>;
}) {
	const focusReturn = useOverlayFocusReturn({
		onOpenAutoFocus,
		onCloseAutoFocus,
		onFocus,
		returnFocusTo,
	});
	return (
		<AlertDialogPortal>
			<AlertDialogOverlay />
			<AlertDialogPrimitive.Content
				data-slot="alert-dialog-content"
				className={cn(
					"bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] grid-cols-1 translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg",
					className,
				)}
				{...props}
				{...focusReturn}
			/>
		</AlertDialogPortal>
	);
}

function AlertDialogHeader({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-dialog-header"
			className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
			{...props}
		/>
	);
}

function AlertDialogFooter({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-dialog-footer"
			className={cn(
				"flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
				className,
			)}
			{...props}
		/>
	);
}

function AlertDialogTitle({
	className,
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Title>) {
	return (
		<AlertDialogPrimitive.Title
			data-slot="alert-dialog-title"
			className={cn("text-lg font-semibold", className)}
			{...props}
		/>
	);
}

function AlertDialogDescription({
	className,
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Description>) {
	return (
		<AlertDialogPrimitive.Description
			data-slot="alert-dialog-description"
			className={cn("text-muted-foreground text-sm", className)}
			{...props}
		/>
	);
}

/**
 * Action and Cancel follow the shadcn new-york-v4 registry: they render through
 * Button asChild with their own data-slots and take Button's variant and size.
 * Content, Header and Footer keep the local layout; upstream's Content `size`
 * prop and its media part are not adopted. Radix Slot appends a className
 * passed here to Button's classes without merging, so it must not repeat or
 * contradict a Button variant class.
 */
function AlertDialogAction({
	className,
	variant = "default",
	size = "default",
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Action> &
	Pick<ComponentProps<typeof Button>, "variant" | "size">) {
	return (
		<Button variant={variant} size={size} asChild>
			<AlertDialogPrimitive.Action
				data-slot="alert-dialog-action"
				className={cn(className)}
				{...props}
			/>
		</Button>
	);
}

function AlertDialogCancel({
	className,
	variant = "outline",
	size = "default",
	...props
}: ComponentProps<typeof AlertDialogPrimitive.Cancel> &
	Pick<ComponentProps<typeof Button>, "variant" | "size">) {
	return (
		<Button variant={variant} size={size} asChild>
			<AlertDialogPrimitive.Cancel
				data-slot="alert-dialog-cancel"
				className={cn(className)}
				{...props}
			/>
		</Button>
	);
}

export {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
};
