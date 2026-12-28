"use client";

import { useState } from "react";
import { GoogleButton } from "#components/auth/google-button";
import { SignUpAgreement } from "#components/legal/sign-up-agreement";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";
import { loginDestination } from "./login-destination";

const logger = createLogger({ component: "LoginOAuth" });

export function LoginOAuth() {
	const [isGoogleLoading, setIsGoogleLoading] = useState(false);

	const handleGoogleLogin = async () => {
		setIsGoogleLoading(true);
		try {
			const supabase = createClient();
			const redirectUrl = `${process.env.NEXT_PUBLIC_APP_URL || window.location.origin}/auth/callback?next=${encodeURIComponent(loginDestination())}`;

			const { error } = await supabase.auth.signInWithOAuth({
				provider: "google",
				options: { redirectTo: redirectUrl },
			});

			if (error) {
				logger.error("[GOOGLE_LOGIN_FAILED]", { error: error.message });
			}
		} catch (error) {
			logger.error("[GOOGLE_LOGIN_ERROR]", {
				error: error instanceof Error ? error.message : String(error),
			});
		} finally {
			setIsGoogleLoading(false);
		}
	};

	return (
		<>
			{/* Divider */}
			<div className="relative">
				<div className="absolute inset-0 flex items-center">
					<span className="w-full border-t border-border/60" />
				</div>
				<div className="relative flex justify-center text-xs">
					<span className="bg-background px-3 text-muted-foreground">
						or continue with
					</span>
				</div>
			</div>

			{/* Google Button */}
			<GoogleButton
				onClick={handleGoogleLogin}
				isLoading={isGoogleLoading}
				mode="login"
				className="w-full"
			/>
			{/* A first Google sign-in creates the account. */}
			<SignUpAgreement className="mb-8 text-center" />
		</>
	);
}
