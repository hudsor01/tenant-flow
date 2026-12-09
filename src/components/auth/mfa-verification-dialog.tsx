"use client";

import { Loader2, Shield } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldError } from "#components/ui/field";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSeparator,
	InputOTPSlot,
} from "#components/ui/input-otp";
import { isExpectedRefusal } from "#lib/expected-refusal-error";
import { logger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";

interface MfaVerificationDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	factorId: string;
	onSuccess: () => void;
	onCancel: () => void;
}

/**
 * MFA Verification Dialog
 * Shown during login when the user has 2FA enabled and needs to complete the second factor.
 */
export function MfaVerificationDialog({
	open,
	onOpenChange,
	factorId,
	onSuccess,
	onCancel,
}: MfaVerificationDialogProps) {
	const [code, setCode] = useState("");
	const [isVerifying, setIsVerifying] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handleVerify = async () => {
		if (code.length !== 6) return;

		setIsVerifying(true);
		setError(null);

		try {
			const supabase = createClient();

			// Create a challenge
			const { data: challengeData, error: challengeError } =
				await supabase.auth.mfa.challenge({ factorId });

			if (challengeError) {
				throw challengeError;
			}

			// Verify the code
			const { error: verifyError } = await supabase.auth.mfa.verify({
				factorId,
				challengeId: challengeData.id,
				code,
			});

			if (verifyError) {
				throw verifyError;
			}

			logger.info("MFA verification successful during login");
			onSuccess();
		} catch (err) {
			// A wrong or expired code is for the person to retry: a warning, not an
			// issue (#lib/supabase/auth-refusal).
			const log = isExpectedRefusal(err) ? logger.warn : logger.error;
			log("MFA verification failed during login", {
				action: "mfa_login_verify",
				metadata: {
					error: err instanceof Error ? err.message : "Unknown error",
				},
			});
			setError("Invalid code. Please try again.");
			setCode("");
		} finally {
			setIsVerifying(false);
		}
	};

	const handleCancel = () => {
		setCode("");
		setError(null);
		onCancel();
	};

	const isInvalid = error !== null;

	// Auto-submit when 6 digits are entered
	const handleCodeChange = (value: string) => {
		setCode(value);
		setError(null);
		if (value.length === 6) {
			// Small delay to show the completed input before verifying
			setTimeout(() => {
				handleVerify();
			}, 100);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Shield className="size-5 text-primary" />
						Two-Factor Authentication
					</DialogTitle>
					<DialogDescription className="mb-0">
						Enter the 6-digit code from your authenticator app to complete sign
						in
					</DialogDescription>
				</DialogHeader>
				<DialogBody className="space-y-6">
					{/* gap-6 keeps the 24px the body's space-y-6 set between the
					    code and its error. */}
					<Field data-invalid={isInvalid} className="gap-6">
						<div className="flex-center py-4">
							{/* The six slots share the row (44px each from sm, where the row
							    is 360px), so the code fits a narrow dialog: fixed 44px slots made
							    a 360px row that ran past a 390px screen. */}
							<InputOTP
								aria-label="6-digit code"
								aria-invalid={isInvalid}
								maxLength={6}
								value={code}
								onChange={handleCodeChange}
								disabled={isVerifying}
								autoFocus
								containerClassName="w-full max-w-90 gap-2 sm:gap-4"
							>
								<InputOTPGroup className="min-w-0 flex-1 gap-2.5 *:data-[slot=input-otp-slot]:h-12 *:data-[slot=input-otp-slot]:w-auto *:data-[slot=input-otp-slot]:min-w-0 *:data-[slot=input-otp-slot]:flex-1 *:data-[slot=input-otp-slot]:rounded-md *:data-[slot=input-otp-slot]:border *:data-[slot=input-otp-slot]:text-xl sm:*:data-[slot=input-otp-slot]:h-14">
									<InputOTPSlot index={0} aria-invalid={isInvalid} />
									<InputOTPSlot index={1} aria-invalid={isInvalid} />
									<InputOTPSlot index={2} aria-invalid={isInvalid} />
								</InputOTPGroup>
								<InputOTPSeparator />
								<InputOTPGroup className="min-w-0 flex-1 gap-2.5 *:data-[slot=input-otp-slot]:h-12 *:data-[slot=input-otp-slot]:w-auto *:data-[slot=input-otp-slot]:min-w-0 *:data-[slot=input-otp-slot]:flex-1 *:data-[slot=input-otp-slot]:rounded-md *:data-[slot=input-otp-slot]:border *:data-[slot=input-otp-slot]:text-xl sm:*:data-[slot=input-otp-slot]:h-14">
									<InputOTPSlot index={3} aria-invalid={isInvalid} />
									<InputOTPSlot index={4} aria-invalid={isInvalid} />
									<InputOTPSlot index={5} aria-invalid={isInvalid} />
								</InputOTPGroup>
							</InputOTP>
						</div>
						{isInvalid && (
							<FieldError className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-center">
								{error}
							</FieldError>
						)}
					</Field>

					{isVerifying && (
						<div className="flex-center gap-2 text-muted-foreground">
							<Loader2 className="size-4 animate-spin" />
							<span className="text-sm">Verifying...</span>
						</div>
					)}
				</DialogBody>
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={handleCancel}
						disabled={isVerifying}
					>
						Cancel
					</Button>
					<Button
						type="button"
						onClick={handleVerify}
						disabled={code.length !== 6 || isVerifying}
					>
						{isVerifying ? (
							<>
								<Loader2 className="size-4 mr-2 animate-spin" />
								Verifying...
							</>
						) : (
							"Verify"
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
