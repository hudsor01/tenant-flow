"use client";

import { Loader2, ShieldOff } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import {
	useMfaEnrollMutation,
	useMfaUnenrollMutation,
	useMfaVerifyMutation,
} from "#hooks/api/use-mfa";
import { isExpectedRefusal } from "#lib/expected-refusal-error";
import { logger } from "#lib/frontend-logger";
import { QrStep, SuccessStep, VerifyStep } from "./two-factor-setup-steps";

interface TwoFactorSetupDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSuccess?: () => void;
}

type SetupStep = "qr" | "verify" | "success";

export function TwoFactorSetupDialog({
	open,
	onOpenChange,
	onSuccess,
}: TwoFactorSetupDialogProps) {
	const enrollMfa = useMfaEnrollMutation();
	const verifyMfa = useMfaVerifyMutation();

	// MutationObserver#updateResult builds a fresh result object on every
	// notify, but the bound `mutate` / `reset` methods (and `isPending`
	// primitive) are stable. Destructure them so effect deps don't re-fire
	// every render — that loop trips React error #185.
	const {
		mutate: enrollMutate,
		reset: resetEnrollMfa,
		status: enrollStatus,
	} = enrollMfa;
	const { reset: resetVerifyMfa } = verifyMfa;

	const [step, setStep] = useState<SetupStep>("qr");
	const [verifyCode, setVerifyCode] = useState("");
	const [enrollmentData, setEnrollmentData] = useState<{
		factorId: string;
		qrCode: string;
		secret: string;
	} | null>(null);

	// Start enrollment once per opening: only from idle, which closing restores.
	// Keyed on "not pending", a failed enrollment started the next one as soon
	// as it settled, so the dialog re-posted the factor in a loop and flickered
	// between the spinner and the error.
	useEffect(() => {
		if (open && !enrollmentData && enrollStatus === "idle") {
			enrollMutate(undefined, {
				onSuccess: (data) => {
					setEnrollmentData({
						factorId: data.factorId,
						qrCode: data.qrCode,
						secret: data.secret,
					});
				},
			});
		}
	}, [open, enrollmentData, enrollStatus, enrollMutate]);

	// Reset state when dialog closes
	useEffect(() => {
		if (!open) {
			setStep("qr");
			setVerifyCode("");
			setEnrollmentData(null);
			resetEnrollMfa();
			resetVerifyMfa();
		}
	}, [open, resetEnrollMfa, resetVerifyMfa]);

	const handleCopySecret = async () => {
		if (enrollmentData?.secret) {
			await navigator.clipboard.writeText(enrollmentData.secret);
			toast.success("Secret copied to clipboard");
		}
	};

	const handleVerify = async () => {
		if (!enrollmentData?.factorId || verifyCode.length !== 6) return;

		try {
			await verifyMfa.mutateAsync({
				factorId: enrollmentData.factorId,
				code: verifyCode,
			});
			setStep("success");
		} catch (error) {
			// A wrong or expired code is for the person to retry: a warning, not an
			// issue (#lib/supabase/auth-refusal).
			const log = isExpectedRefusal(error) ? logger.warn : logger.error;
			log("MFA verification failed", {
				action: "mfa_verify",
				metadata: {
					error: error instanceof Error ? error.message : "Unknown error",
				},
			});
			setVerifyCode("");
		}
	};

	const handleComplete = () => {
		onOpenChange(false);
		onSuccess?.();
	};

	const isLoading = enrollMfa.isPending || verifyMfa.isPending;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				{step === "qr" && (
					<QrStep
						enrollmentData={enrollmentData}
						enrollPending={enrollMfa.isPending}
						enrollError={enrollMfa.error}
						isLoading={isLoading}
						onCopySecret={handleCopySecret}
						onContinue={() => setStep("verify")}
						onCancel={() => onOpenChange(false)}
					/>
				)}

				{step === "verify" && (
					<VerifyStep
						verifyCode={verifyCode}
						onVerifyCodeChange={(code) => {
							setVerifyCode(code);
							// A new code clears the error from the last attempt, as the login MFA
							// dialog does: the slots stop drawing invalid while it is typed.
							if (verifyMfa.error) resetVerifyMfa();
						}}
						verifyPending={verifyMfa.isPending}
						verifyError={verifyMfa.error}
						onVerify={handleVerify}
						onBack={() => setStep("qr")}
					/>
				)}

				{step === "success" && <SuccessStep onComplete={handleComplete} />}
			</DialogContent>
		</Dialog>
	);
}

interface DisableTwoFactorDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	factorId: string;
	onSuccess?: () => void;
}

export function DisableTwoFactorDialog({
	open,
	onOpenChange,
	factorId,
	onSuccess,
}: DisableTwoFactorDialogProps) {
	const unenrollMfa = useMfaUnenrollMutation();

	const handleDisable = async () => {
		try {
			await unenrollMfa.mutateAsync(factorId);
			onOpenChange(false);
			onSuccess?.();
		} catch (error) {
			logger.error("Failed to disable 2FA", {
				action: "mfa_unenroll",
				metadata: {
					error: error instanceof Error ? error.message : "Unknown error",
				},
			});
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-destructive-text">
						<ShieldOff className="size-5" />
						Disable two-factor authentication?
					</DialogTitle>
					{/* mfa.unenroll deletes the factor: turning 2FA on again means a new
					    QR scan. */}
					<DialogDescription className="mb-0">
						Signing in will ask only for your password, and the codes from your
						authenticator app stop working. To turn it on again, you set it up
						again.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={unenrollMfa.isPending}
					>
						Cancel
					</Button>
					<Button
						type="button"
						variant="destructive"
						onClick={handleDisable}
						disabled={unenrollMfa.isPending}
					>
						{unenrollMfa.isPending ? (
							<>
								<Loader2 className="size-4 mr-2 animate-spin" />
								Disabling...
							</>
						) : (
							"Disable 2FA"
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
