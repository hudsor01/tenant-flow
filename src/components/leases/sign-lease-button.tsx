"use client";

import { CheckCircle2, PenLine } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "#components/ui/alert-dialog";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { Field, FieldLabel } from "#components/ui/field";
import { useSignLeaseAsOwnerMutation } from "#hooks/api/use-lease-signature-mutations";
import { createLogger } from "#lib/frontend-logger";
import { cn } from "#lib/utils";

const logger = createLogger({ component: "SignLeaseButton" });

interface SignLeaseButtonProps {
	leaseId: string;
	disabled?: boolean;
	alreadySigned?: boolean;
	className?: string;
	variant?: "default" | "outline" | "secondary" | "ghost";
	size?: "default" | "sm" | "lg" | "icon";
}

/**
 * Button for the OWNER to sign a lease in-app (direct signature with IP +
 * user-agent capture). Shows a confirmation dialog with legal acknowledgment.
 * Tenants sign via the emailed single-use /sign/[token] link — they are
 * records, not auth users — so there is no in-app tenant signing path.
 */
export function SignLeaseButton({
	leaseId,
	disabled = false,
	alreadySigned = false,
	className,
	variant = "default",
	size = "default",
}: SignLeaseButtonProps) {
	const [agreed, setAgreed] = useState(false);
	const [open, setOpen] = useState(false);
	const mutation = useSignLeaseAsOwnerMutation();

	const handleSign = async () => {
		if (!agreed) {
			toast.error("Please agree to the terms before signing");
			return;
		}

		try {
			await mutation.mutateAsync(leaseId);
			toast.success("Lease signed successfully", {
				description: "Your signature has been recorded.",
				icon: <CheckCircle2 className="h-4 w-4 text-success" />,
			});
			setOpen(false);
			setAgreed(false);
		} catch (error) {
			// FORMFIX-08: useSignLeaseAsOwnerMutation's built-in onError already fires
			// the single error toast; only log here to avoid a duplicate.
			logger.error("Sign lease failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	if (alreadySigned) {
		return (
			<Button
				variant="outline"
				size={size}
				disabled
				className={cn(
					"gap-2 text-success-text border-success/20 dark:border-success/20",
					className,
				)}
			>
				<CheckCircle2 className="h-4 w-4" />
				Signed
			</Button>
		);
	}

	return (
		<AlertDialog open={open} onOpenChange={setOpen}>
			<AlertDialogTrigger asChild>
				<Button
					variant={variant}
					size={size}
					disabled={disabled}
					className={cn("gap-2", className)}
					data-testid="sign-lease-owner-button"
				>
					<PenLine className="h-4 w-4" />
					Sign Lease
				</Button>
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Sign this lease as the owner?</AlertDialogTitle>
					{/* A div, not the description's own <p>: it holds three paragraphs.
					    Until the tenant signs, cancelling the request (lease-signature
					    "cancel") clears the owner's signature, so it is not final. */}
					<AlertDialogDescription asChild className="mb-0 space-y-3">
						<div>
							<p>
								You are about to electronically sign this lease agreement as the{" "}
								<strong>owner</strong>.
							</p>
							<p>
								By signing, you acknowledge that you have read and agree to all
								terms and conditions outlined in the lease agreement.
							</p>
							<p className="mb-0 text-warning-text font-medium">
								Your signature is legally binding. If the tenant has already
								signed, the lease becomes active; until they sign, cancelling
								the signature request clears it.
							</p>
						</div>
					</AlertDialogDescription>
				</AlertDialogHeader>

				<Field
					orientation="horizontal"
					className="items-start gap-3 py-4 px-4 bg-muted/50 rounded-lg"
				>
					<Checkbox
						id="agree-terms"
						checked={agreed}
						onCheckedChange={(checked) => setAgreed(checked === true)}
					/>
					<FieldLabel
						htmlFor="agree-terms"
						className="text-sm leading-relaxed cursor-pointer"
					>
						I confirm that I have read and understood the lease agreement, and I
						agree to be legally bound by its terms.
					</FieldLabel>
				</Field>

				<AlertDialogFooter>
					<AlertDialogCancel disabled={mutation.isPending}>
						Cancel
					</AlertDialogCancel>
					<AlertDialogAction
						onClick={(e) => {
							e.preventDefault();
							handleSign();
						}}
						disabled={!agreed || mutation.isPending}
					>
						{mutation.isPending ? (
							"Signing..."
						) : (
							<>
								<PenLine className="h-4 w-4" />
								Sign as Owner
							</>
						)}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
