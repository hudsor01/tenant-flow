"use client";

import { Camera, Loader2 } from "lucide-react";
import { type ComponentProps, useRef, useState } from "react";
import { Button } from "#components/ui/button";
import { prepareReceiptPhoto } from "./receipt-photo";

/**
 * Opens a phone's camera and hands over the photo (phase 77). Shown on touch
 * screens only: with a mouse there is no camera to point at a receipt, and
 * `capture` opens the plain file picker there.
 */
export function ReceiptPhotoButton({
	children,
	onPhoto,
	disabled = false,
	variant = "outline",
}: {
	children: string;
	onPhoto: (photo: File) => void;
	disabled?: boolean;
	variant?: ComponentProps<typeof Button>["variant"];
}) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [preparing, setPreparing] = useState(false);

	const take = async (photo: File | undefined) => {
		// The same photo can be chosen again after it is removed.
		if (inputRef.current) inputRef.current.value = "";
		if (photo === undefined) return;
		setPreparing(true);
		const prepared = await prepareReceiptPhoto(photo);
		setPreparing(false);
		onPhoto(prepared);
	};

	return (
		<div className="hidden pointer-coarse:block">
			<Button
				type="button"
				variant={variant}
				disabled={disabled || preparing}
				onClick={() => inputRef.current?.click()}
			>
				{preparing ? (
					<Loader2 aria-hidden="true" className="size-4 animate-spin" />
				) : (
					<Camera aria-hidden="true" className="size-4" />
				)}
				{children}
			</Button>
			{/* Not rendered, or screen readers would find the button twice. */}
			<input
				ref={inputRef}
				type="file"
				accept="image/jpeg,image/png,image/webp"
				capture="environment"
				aria-label={children}
				disabled={disabled || preparing}
				onChange={(event) => void take(event.target.files?.[0])}
				className="hidden"
			/>
		</div>
	);
}
