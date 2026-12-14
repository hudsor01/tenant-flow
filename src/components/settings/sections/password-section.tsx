"use client";

import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { IconButton } from "#components/ui/icon-button";
import { Input } from "#components/ui/input";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { handleMutationError } from "#lib/mutation-error-handler";
import { isWrongPassword } from "#lib/supabase/auth-refusal";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import {
	PASSWORD_COMPLEXITY_MESSAGE,
	PASSWORD_COMPLEXITY_RE,
} from "#lib/validation/auth";

export function PasswordSection() {
	const supabase = createClient();
	const [showCurrentPassword, setShowCurrentPassword] = useState(false);
	const [currentPassword, setCurrentPassword] = useState("");
	const [newPassword, setNewPassword] = useState("");
	const [confirmPassword, setConfirmPassword] = useState("");

	const updatePassword = useMutation({
		mutationFn: async () => {
			if (newPassword !== confirmPassword) {
				throw new Error("Passwords do not match");
			}
			if (newPassword.length < VALIDATION_LIMITS.PASSWORD_MIN_LENGTH) {
				throw new Error(
					`Password must be at least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`,
				);
			}
			if (!PASSWORD_COMPLEXITY_RE.test(newPassword)) {
				throw new Error(PASSWORD_COMPLEXITY_MESSAGE);
			}

			const user = await getCachedUser();
			if (!user?.email) throw new Error("Unable to verify user");

			const { error: signInError } = await supabase.auth.signInWithPassword({
				email: user.email,
				password: currentPassword,
			});
			if (signInError) {
				if (isWrongPassword(signInError)) {
					throw new ExpectedRefusalError("Current password is incorrect");
				}
				throw signInError;
			}

			const { error } = await supabase.auth.updateUser({
				password: newPassword,
			});
			if (error) throw error;
		},
		onSuccess: () => {
			toast.success("Password updated successfully");
			setCurrentPassword("");
			setNewPassword("");
			setConfirmPassword("");
		},
		onError: (error) => {
			handleMutationError(error, "Update password");
		},
	});

	const confirmMismatch =
		confirmPassword.length > 0 && newPassword !== confirmPassword;

	const handlePasswordSubmit = (e: SubmitEvent) => {
		e.preventDefault();
		updatePassword.mutate();
	};

	return (
		<BlurFade delay={0.15}>
			<section className="rounded-lg border bg-card p-6">
				<h3 className="mb-4 text-sm font-medium text-muted-foreground uppercase tracking-wider">
					Password
				</h3>

				<form onSubmit={handlePasswordSubmit} className="space-y-4">
					<Field>
						<FieldLabel htmlFor="currentPassword">Current Password</FieldLabel>
						{/* The toggle is a 44px IconButton over the input's right end
						    (pr-11 keeps the text clear of it), with the primitives'
						    3px focus ring (QA 2026-11-28 S-06, D10). */}
						<div className="relative">
							<Input
								id="currentPassword"
								type={showCurrentPassword ? "text" : "password"}
								placeholder="Enter current password"
								value={currentPassword}
								onChange={(e) => setCurrentPassword(e.target.value)}
								autoComplete="current-password"
								className="pr-11"
							/>
							<IconButton
								variant="ghost"
								onClick={() => setShowCurrentPassword(!showCurrentPassword)}
								className="absolute top-0 right-0 text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent"
								label={showCurrentPassword ? "Hide password" : "Show password"}
							>
								{showCurrentPassword ? (
									<EyeOff className="size-4" aria-hidden="true" />
								) : (
									<Eye className="size-4" aria-hidden="true" />
								)}
							</IconButton>
						</div>
					</Field>

					<Field>
						<FieldLabel htmlFor="newPassword">New Password</FieldLabel>
						<Input
							id="newPassword"
							data-testid="password-strength"
							type="password"
							placeholder="Enter new password"
							value={newPassword}
							onChange={(e) => setNewPassword(e.target.value)}
							disabled={updatePassword.isPending}
							autoComplete="new-password"
						/>
						<FieldDescription className="text-xs">
							Must be at least {VALIDATION_LIMITS.PASSWORD_MIN_LENGTH}{" "}
							characters and include uppercase, lowercase, a number, and a
							special character. Avoid reusing recent passwords.
						</FieldDescription>
					</Field>

					<Field data-invalid={confirmMismatch}>
						<FieldLabel htmlFor="confirmPassword">
							Confirm New Password
						</FieldLabel>
						<Input
							id="confirmPassword"
							type="password"
							placeholder="Confirm new password"
							value={confirmPassword}
							onChange={(e) => setConfirmPassword(e.target.value)}
							autoComplete="new-password"
							aria-invalid={confirmMismatch}
						/>
						{confirmMismatch && (
							<FieldError className="text-xs flex items-center gap-1">
								<AlertTriangle className="h-3 w-3" />
								Passwords do not match
							</FieldError>
						)}
						{confirmPassword &&
							newPassword === confirmPassword &&
							newPassword.length >= VALIDATION_LIMITS.PASSWORD_MIN_LENGTH &&
							PASSWORD_COMPLEXITY_RE.test(newPassword) && (
								<p className="mb-0 text-xs text-primary-text flex items-center gap-1">
									<CheckCircle className="h-3 w-3" />
									Passwords match
								</p>
							)}
					</Field>

					<div className="flex justify-end">
						<Button
							type="submit"
							disabled={
								updatePassword.isPending ||
								!currentPassword ||
								!newPassword ||
								!confirmPassword ||
								newPassword !== confirmPassword ||
								newPassword.length < VALIDATION_LIMITS.PASSWORD_MIN_LENGTH ||
								!PASSWORD_COMPLEXITY_RE.test(newPassword)
							}
						>
							{updatePassword.isPending ? (
								<span className="flex items-center gap-2">
									<Loader2 className="size-4 animate-spin" aria-hidden="true" />
									Updating...
								</span>
							) : (
								"Update Password"
							)}
						</Button>
					</div>
				</form>
			</section>
		</BlurFade>
	);
}
