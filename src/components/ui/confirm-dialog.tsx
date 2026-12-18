"use client";

import type { RefObject } from "react";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";

interface ConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	confirmText?: string;
	/** The cancel button's label; "Cancel" unless the action names its own. */
	cancelText?: string;
	confirmVariant?: "default" | "destructive";
	onConfirm: () => void;
	loading?: boolean;
	/** Focus target on close when the opener is no longer in the document. */
	returnFocusTo?: RefObject<HTMLElement | null>;
	onOpenAutoFocus?: (event: Event) => void;
	/** Runs before the focus return; preventDefault() keeps control. */
	onCloseAutoFocus?: (event: Event) => void;
}

export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmText = "Confirm",
	cancelText = "Cancel",
	confirmVariant = "destructive",
	onConfirm,
	loading = false,
	returnFocusTo,
	onOpenAutoFocus,
	onCloseAutoFocus,
}: ConfirmDialogProps) {
	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent
				{...(returnFocusTo ? { returnFocusTo } : {})}
				{...(onOpenAutoFocus ? { onOpenAutoFocus } : {})}
				{...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
			>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription className="mb-0">
						{description}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={loading}>{cancelText}</AlertDialogCancel>
					<AlertDialogAction
						onClick={onConfirm}
						disabled={loading}
						variant={confirmVariant}
					>
						{loading ? "Processing..." : confirmText}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
