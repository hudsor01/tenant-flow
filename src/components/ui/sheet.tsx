"use client";

/**
 * shadcn new-york-v4 registry item `sheet` (local divergences are recorded in
 * the divergence register).
 *
 * QA 2026-11-28 C-01: SheetContent returns focus to the element that opened
 * it (useOverlayFocusReturn), as DialogContent does; Radix returns focus only
 * to a SheetTrigger, so a sheet opened from state dropped focus to <body>.
 *
 * QA 2026-11-28 S-06 (D10): the close button draws the primitives' one focus
 * style, a 3px ring-ring ring on focus-visible, where upstream draws a 2px
 * ring offset 2px on any focus.
 *
 * QA 2026-11-28 C-03: SheetFooter lays out like DialogFooter (a reversed
 * column, then a right-aligned row from sm), where upstream always stacks its
 * buttons full width: a drawer's Cancel / Save sat stacked while every
 * dialog's sat side by side.
 */
import { XIcon } from "lucide-react";
import { Dialog as SheetPrimitive } from "radix-ui";
import type { ComponentProps, RefObject } from "react";
import { useOverlayFocusReturn } from "#hooks/use-overlay-focus-return";
import { cn } from "#lib/utils";

function Sheet({ ...props }: ComponentProps<typeof SheetPrimitive.Root>) {
	return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({
	...props
}: ComponentProps<typeof SheetPrimitive.Trigger>) {
	return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetPortal({
	...props
}: ComponentProps<typeof SheetPrimitive.Portal>) {
	return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({
	className,
	...props
}: ComponentProps<typeof SheetPrimitive.Overlay>) {
	return (
		<SheetPrimitive.Overlay
			data-slot="sheet-overlay"
			className={cn(
				"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
				className,
			)}
			{...props}
		/>
	);
}

function SheetContent({
	className,
	children,
	side = "right",
	onOpenAutoFocus,
	onCloseAutoFocus,
	onFocus,
	returnFocusTo,
	...props
}: ComponentProps<typeof SheetPrimitive.Content> & {
	side?: "top" | "right" | "bottom" | "left";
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
		<SheetPortal>
			<SheetOverlay />
			<SheetPrimitive.Content
				data-slot="sheet-content"
				className={cn(
					"bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-50 flex flex-col gap-4 shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
					side === "right" &&
						"data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
					side === "left" &&
						"data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
					side === "top" &&
						"data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
					side === "bottom" &&
						"data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t",
					className,
				)}
				{...props}
				{...focusReturn}
			>
				{children}
				<SheetPrimitive.Close
					aria-label="Close"
					className="data-[state=open]:bg-secondary absolute top-4 right-4 inline-flex items-center justify-center min-h-11 min-w-11 rounded-xs opacity-70 transition-opacity outline-none hover:opacity-100 focus-visible:ring-ring focus-visible:ring-[3px] disabled:pointer-events-none"
				>
					<XIcon className="size-4" />
				</SheetPrimitive.Close>
			</SheetPrimitive.Content>
		</SheetPortal>
	);
}

function SheetHeader({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-header"
			className={cn("flex flex-col gap-1.5 p-4", className)}
			{...props}
		/>
	);
}

function SheetFooter({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-footer"
			className={cn(
				"mt-auto flex flex-col-reverse gap-2 p-4 sm:flex-row sm:justify-end",
				className,
			)}
			{...props}
		/>
	);
}

function SheetTitle({
	className,
	...props
}: ComponentProps<typeof SheetPrimitive.Title>) {
	return (
		<SheetPrimitive.Title
			data-slot="sheet-title"
			className={cn("text-foreground font-semibold", className)}
			{...props}
		/>
	);
}

function SheetDescription({
	className,
	...props
}: ComponentProps<typeof SheetPrimitive.Description>) {
	return (
		<SheetPrimitive.Description
			data-slot="sheet-description"
			className={cn("text-muted-foreground text-sm", className)}
			{...props}
		/>
	);
}

export {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
};
