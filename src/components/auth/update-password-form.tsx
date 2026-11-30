"use client";

import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ComponentPropsWithoutRef, SubmitEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";

import { PasswordStrength } from "#components/auth/password-strength";
import { Alert, AlertDescription } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
	cardVariants,
} from "#components/ui/card";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "#components/ui/input-group";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import {
	handleMutationError,
	userFacingErrorMessage,
} from "#lib/mutation-error-handler";
import { createClient } from "#lib/supabase/client";
import { cn } from "#lib/utils";
import {
	PASSWORD_COMPLEXITY_MESSAGE,
	PASSWORD_COMPLEXITY_RE,
} from "#lib/validation/auth";

export function UpdatePasswordForm({
	className,
	...props
}: ComponentPropsWithoutRef<"div">) {
	const [password, setPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");
	const [showConfirmPassword, setShowConfirmPassword] = useState(false);
	const router = useRouter();

	// TanStack Query mutation with enhanced feedback
	const updatePasswordMutation = useMutation({
		mutationFn: async (password: string) => {
			if (password !== confirmPassword) {
				throw new Error("Passwords do not match");
			}
			if (password.length < VALIDATION_LIMITS.PASSWORD_MIN_LENGTH) {
				throw new Error(
					`Password must be at least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`,
				);
			}
			if (!PASSWORD_COMPLEXITY_RE.test(password)) {
				throw new Error(PASSWORD_COMPLEXITY_MESSAGE);
			}
			const supabaseClient = createClient();
			const { error } = await supabaseClient.auth.updateUser({ password });
			if (error) throw error;
			return { success: true };
		},
		onSuccess: () => {
			toast.success("Password reset successful. Please log in.");
			setTimeout(() => router.push("/login"), 1500);
		},
		onError: (error) => {
			handleMutationError(error, "Update password");
		},
	});

	const handleUpdatePassword = async (e: SubmitEvent) => {
		e.preventDefault();
		updatePasswordMutation.mutate(password);
	};

	// One boolean marks the confirm field invalid (shadcn Field: data-invalid
	// on Field, aria-invalid on the control) and shows its mismatch message.
	const confirmMismatch =
		confirmPassword.length > 0 &&
		password.length > 0 &&
		password !== confirmPassword;

	return (
		<div className={cn("max-w-md mx-auto", className)} {...props}>
			<Card
				className={cn(
					cardVariants({ variant: "default" }),
					"shadow-xl border-2",
				)}
			>
				<CardHeader className="text-center space-y-4">
					<div className="mx-auto bg-primary/10 p-3 rounded-full w-fit">
						<Lock className="size-6 text-primary" />
					</div>
					<div className="space-y-2">
						<CardTitle className="typography-h2">Reset Your Password</CardTitle>
						<CardDescription className="leading-relaxed">
							Please enter a strong new password to secure your account.
						</CardDescription>
					</div>
				</CardHeader>
				<CardContent className="space-y-6">
					<form onSubmit={handleUpdatePassword} className="space-y-6">
						<div className="space-y-4">
							{/* New Password Field with PasswordStrength */}
							<Field>
								<FieldLabel htmlFor="password">New password</FieldLabel>
								<PasswordStrength
									id="password"
									placeholder="Enter your new password"
									value={password}
									onChange={(e) => setPassword(e.target.value)}
									disabled={updatePasswordMutation.isPending}
									showStrengthIndicator={true}
									minLength={VALIDATION_LIMITS.PASSWORD_MIN_LENGTH}
								/>
								<FieldError />
							</Field>

							{/* Confirm Password Field */}
							<Field data-invalid={confirmMismatch}>
								<FieldLabel htmlFor="confirmPassword">
									Confirm password
								</FieldLabel>
								<InputGroup>
									<InputGroupInput
										id="confirmPassword"
										name="confirmPassword"
										type={showConfirmPassword ? "text" : "password"}
										placeholder="Confirm your new password"
										autoComplete="new-password"
										value={confirmPassword}
										onChange={(e) => setConfirmPassword(e.target.value)}
										disabled={updatePasswordMutation.isPending}
										aria-invalid={confirmMismatch}
									/>
									<InputGroupAddon align="inline-end">
										<button
											type="button"
											onClick={() =>
												setShowConfirmPassword(!showConfirmPassword)
											}
											className="text-muted-foreground hover:text-foreground focus:text-primary-text transition-colors"
											tabIndex={-1}
										>
											{showConfirmPassword ? <EyeOff /> : <Eye />}
											<span className="sr-only">
												{showConfirmPassword
													? "Hide password"
													: "Show password"}
											</span>
										</button>
									</InputGroupAddon>
								</InputGroup>
								{confirmMismatch && (
									<FieldError className="flex items-center gap-1 text-xs">
										<AlertTriangle className="size-3" aria-hidden="true" />
										Passwords do not match
									</FieldError>
								)}
								{confirmPassword.length > 0 &&
									password.length > 0 &&
									password === confirmPassword && (
										<p className="mb-0 text-xs text-primary-text flex items-center gap-1">
											<CheckCircle2 className="size-3" />
											Passwords match
										</p>
									)}
							</Field>
						</div>

						{updatePasswordMutation.isError && (
							<Alert variant="destructive">
								<AlertTriangle className="size-4" />
								<AlertDescription>
									{userFacingErrorMessage(
										updatePasswordMutation.error,
										"An error occurred while updating your password",
									)}
								</AlertDescription>
							</Alert>
						)}

						<Button
							type="submit"
							className={cn(
								"bg-primary text-primary-foreground hover:bg-primary-text dark:hover:bg-primary/90 h-11 rounded-md px-8",
								"w-full font-semibold hover:scale-105",
							)}
							disabled={
								updatePasswordMutation.isPending ||
								!password ||
								!confirmPassword ||
								password !== confirmPassword ||
								password.length < VALIDATION_LIMITS.PASSWORD_MIN_LENGTH ||
								!PASSWORD_COMPLEXITY_RE.test(password)
							}
						>
							{updatePasswordMutation.isPending ? (
								<>
									<div className="animate-spin rounded-full size-4 border-b-2 border-primary-foreground mr-2" />
									Saving...
								</>
							) : (
								"Save new password"
							)}
						</Button>
					</form>

					<div className="text-center pt-4 border-t border-border">
						<p className="mb-0 text-caption text-muted-foreground">
							Your password is stored only as a one-way hash, never as readable
							text.
						</p>
					</div>
				</CardContent>
			</Card>
		</div>
	);
}
