"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldLabel,
} from "#components/ui/field";
import { Switch } from "#components/ui/switch";
import {
	adTrackingAllowed,
	globalPrivacyControlOn,
} from "#lib/analytics/ad-consent";
import { adOptInRequired } from "#lib/analytics/ad-region";
import { setAdTrackingAllowed } from "#lib/analytics/meta-pixel";

interface PrivacyChoicesDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * Your Privacy Choices (pre-campaign fix list P0-1): the switch that turns
 * advertising measurement with Meta off or back on for this browser. Loaded
 * on demand by `PrivacyChoicesButton`, so no public page ships the dialog or
 * the switch until a visitor asks for them. With Global Privacy Control on,
 * the switch is off and cannot be turned on: the signal decides.
 */
export function PrivacyChoicesDialog({
	open,
	onOpenChange,
}: PrivacyChoicesDialogProps) {
	const gpc = globalPrivacyControlOn();
	const optIn = adOptInRequired();
	const [allowed, setAllowed] = useState(adTrackingAllowed);

	const handleChange = (checked: boolean) => {
		const stored = setAdTrackingAllowed(checked);
		setAllowed(adTrackingAllowed());
		if (!stored) {
			toast.error("Your choice could not be saved", {
				description:
					"This browser blocks site storage. Allow it for tenantflow.app, then try again.",
			});
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Your Privacy Choices</DialogTitle>
					<DialogDescription className="mb-0">
						On our public pages, Meta&apos;s pixel tells Meta which pages you
						view and whether you create an account, so we can measure our ads on
						Facebook and Instagram. California law calls this sharing. Your
						choice applies to this browser.
						{optIn &&
							" It also covers the ad or link that brought you here and the ID for your visit, which your browser keeps only if you allow it."}
					</DialogDescription>
				</DialogHeader>
				<Field orientation="horizontal">
					<FieldContent>
						<FieldLabel htmlFor="privacy-choices-meta">
							{optIn
								? "Allow ad measurement"
								: "Share with Meta for ad measurement"}
						</FieldLabel>
						<FieldDescription>
							{gpc
								? "Off: your browser sends a Global Privacy Control signal, which we honor."
								: optIn
									? "Turning this off also deletes Meta's cookies (_fbp and _fbc), the campaign record and the visit ID."
									: "Turning this off also deletes Meta's cookies (_fbp and _fbc)."}
						</FieldDescription>
					</FieldContent>
					<Switch
						id="privacy-choices-meta"
						checked={allowed}
						disabled={gpc}
						onCheckedChange={handleChange}
					/>
				</Field>
			</DialogContent>
		</Dialog>
	);
}
