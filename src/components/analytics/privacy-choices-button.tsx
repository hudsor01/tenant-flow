"use client";

import { useState } from "react";
import { toast } from "sonner";
import { cn } from "#lib/utils";

/** The dialog component, once its chunk has loaded. */
type ChoicesDialogComponent =
	typeof import("./privacy-choices-dialog").PrivacyChoicesDialog;

/**
 * The "Your Privacy Choices" link of the footer and the Privacy Policy
 * (pre-campaign fix list P0-1). A text button styled like the links beside
 * it: each use passes the classes that give the button the look its
 * neighbors get from the base link styles and, in the policy, the prose
 * styles, which reach no button. The dialog (Radix Dialog and Switch) is
 * imported on the first click, not with the page: this button is on every
 * public page, and none of them should ship the dialog's code for a visitor
 * who never opens it.
 */
export function PrivacyChoicesButton({ className }: { className?: string }) {
	const [ChoicesDialog, setChoicesDialog] =
		useState<ChoicesDialogComponent | null>(null);
	const [open, setOpen] = useState(false);
	const [openCount, setOpenCount] = useState(0);

	const openChoices = async () => {
		// A new dialog on each open, so it reads the stored choice afresh: the
		// page's other Your Privacy Choices control, or another tab, may have
		// changed it since this one last closed.
		setOpenCount((count) => count + 1);
		if (ChoicesDialog) {
			setOpen(true);
			return;
		}
		try {
			const { PrivacyChoicesDialog } = await import("./privacy-choices-dialog");
			setChoicesDialog(() => PrivacyChoicesDialog);
			setOpen(true);
		} catch {
			toast.error("Your Privacy Choices could not be opened", {
				description: "Check your connection and try again.",
			});
		}
	};

	return (
		<>
			{/* A text link, so no 44px touch floor (globals.css, below 48rem): it
			    would grow the line box. Inside a sentence the target falls under
			    the WCAG 2.5.8 inline exception, and in the footer list it sits
			    8px below the item above it, as the links beside it do. */}
			<button
				type="button"
				onClick={openChoices}
				className={cn("min-h-0 min-w-0 text-left", className)}
			>
				Your Privacy Choices
			</button>
			{ChoicesDialog ? (
				<ChoicesDialog key={openCount} open={open} onOpenChange={setOpen} />
			) : null}
		</>
	);
}
