import { CheckCircle2, Copy, Loader2, Shield } from "lucide-react";
import { Button } from "#components/ui/button";
import {
	DialogBody,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldError } from "#components/ui/field";
import { IconButton } from "#components/ui/icon-button";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSeparator,
	InputOTPSlot,
} from "#components/ui/input-otp";

interface EnrollmentData {
	factorId: string;
	qrCode: string;
	secret: string;
}

interface QrStepProps {
	enrollmentData: EnrollmentData | null;
	enrollPending: boolean;
	enrollError: unknown;
	isLoading: boolean;
	onCopySecret: () => void;
	onContinue: () => void;
	onCancel: () => void;
}

export function QrStep({
	enrollmentData,
	enrollPending,
	enrollError,
	isLoading,
	onCopySecret,
	onContinue,
	onCancel,
}: QrStepProps) {
	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2">
					<Shield className="size-5" />
					Set Up Two-Factor Authentication
				</DialogTitle>
				<DialogDescription className="mb-0">
					Scan the QR code with your authenticator app (Google Authenticator,
					Authy, etc.)
				</DialogDescription>
			</DialogHeader>
			<DialogBody className="space-y-6">
				{enrollPending ? (
					<div className="flex-center py-12">
						<Loader2 className="size-8 animate-spin text-muted-foreground" />
					</div>
				) : enrollmentData?.qrCode ? (
					<>
						<div className="flex-center">
							{/* bg-white intentional: QR codes require true white background for scanning */}
							<div className="rounded-lg border bg-white p-4">
								<img
									src={enrollmentData.qrCode}
									alt="QR Code for authenticator app"
									className="size-48"
								/>
							</div>
						</div>

						<div className="space-y-2">
							<p className="text-sm font-medium">
								Or enter this code manually:
							</p>
							<div className="flex items-center gap-2">
								<code className="flex-1 rounded-md bg-muted px-3 py-2 font-mono text-sm break-all">
									{enrollmentData.secret}
								</code>
								<IconButton
									type="button"
									variant="outline"
									onClick={onCopySecret}
									label="Copy secret to clipboard"
								>
									<Copy className="size-4" />
								</IconButton>
							</div>
						</div>
					</>
				) : enrollError ? (
					<div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-center">
						<p className="mb-0 text-destructive-text">
							Failed to start 2FA setup. Please try again.
						</p>
					</div>
				) : null}
			</DialogBody>
			<DialogFooter>
				<Button
					type="button"
					variant="outline"
					onClick={onCancel}
					disabled={isLoading}
				>
					Cancel
				</Button>
				<Button
					type="button"
					onClick={onContinue}
					disabled={!enrollmentData || isLoading}
				>
					Continue
				</Button>
			</DialogFooter>
		</>
	);
}

interface VerifyStepProps {
	verifyCode: string;
	onVerifyCodeChange: (code: string) => void;
	verifyPending: boolean;
	verifyError: unknown;
	onVerify: () => void;
	onBack: () => void;
}

export function VerifyStep({
	verifyCode,
	onVerifyCodeChange,
	verifyPending,
	verifyError,
	onVerify,
	onBack,
}: VerifyStepProps) {
	const isInvalid = verifyError !== null;
	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2">
					<Shield className="size-5" />
					Verify Your Code
				</DialogTitle>
				<DialogDescription className="mb-0">
					Enter the 6-digit code from your authenticator app to complete setup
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
							value={verifyCode}
							onChange={onVerifyCodeChange}
							disabled={verifyPending}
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
							Invalid code. Please try again.
						</FieldError>
					)}
				</Field>
			</DialogBody>
			<DialogFooter>
				<Button
					type="button"
					variant="outline"
					onClick={onBack}
					disabled={verifyPending}
				>
					Back
				</Button>
				<Button
					type="button"
					onClick={onVerify}
					disabled={verifyCode.length !== 6 || verifyPending}
				>
					{verifyPending ? (
						<>
							<Loader2 className="size-4 mr-2 animate-spin" />
							Verifying...
						</>
					) : (
						"Verify & Enable"
					)}
				</Button>
			</DialogFooter>
		</>
	);
}

interface SuccessStepProps {
	onComplete: () => void;
}

export function SuccessStep({ onComplete }: SuccessStepProps) {
	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2 text-success-text">
					<CheckCircle2 className="size-5" />
					Two-Factor Authentication Enabled
				</DialogTitle>
			</DialogHeader>
			<DialogBody>
				<div className="space-y-4 py-4 text-center">
					<div className="mx-auto size-16 rounded-full bg-success/10 flex-center">
						<Shield className="size-8 text-success" />
					</div>
					<div className="space-y-2">
						<p className="font-medium">Your account is now more secure</p>
						<p className="mb-0 text-sm text-muted-foreground">
							You&apos;ll need your authenticator app to sign in from now on.
						</p>
					</div>
				</div>
			</DialogBody>
			<DialogFooter className="sm:justify-center">
				<Button type="button" onClick={onComplete}>
					Done
				</Button>
			</DialogFooter>
		</>
	);
}
