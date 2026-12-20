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
 * it. The dialog (Radix Dialog and Switch) is imported on the first click,
 * not with the page: this button is on every public page, and none of them
 * should ship the dialog's code for a visitor who never opens it.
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
			toast.error("Your privacy choices could not be opened", {
				description: "Check your connection and try again.",
			});
		}
	};

	return (
		<>
			<button
				type="button"
				onClick={openChoices}
				className={cn("text-left", className)}
			>
				Your Privacy Choices
			</button>
			{ChoicesDialog ? (
				<ChoicesDialog key={openCount} open={open} onOpenChange={setOpen} />
			) : null}
		</>
	);
}
