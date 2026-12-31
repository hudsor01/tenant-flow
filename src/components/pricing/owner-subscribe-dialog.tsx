"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { SignUpAgreement } from "#components/legal/sign-up-agreement";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { adTrackingAllowed } from "#lib/analytics/ad-consent";
import { readAttribution } from "#lib/analytics/attribution";
import {
	registrationReportKey,
	trackRegistration,
} from "#lib/analytics/meta-pixel";
import { storePendingConfirmationEmail } from "#lib/auth-pending-confirmation";
import { useAppForm } from "#lib/forms/form-hook";
import { PRIVACY_VERSION, TERMS_VERSION } from "#lib/legal/versions";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import { subscribeFormOptions } from "./owner-subscribe-form-options";
import { SubscribeFormFields } from "./owner-subscribe-plan-selector";
import { useSignupSteps } from "./use-signup-steps";

interface OwnerSubscribeDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onComplete: (payload: {
		email: string;
		tenant_id?: string;
		requiresEmailConfirmation?: boolean;
	}) => Promise<void> | void;
	planName?: string;
	planCta?: string;
	/** What the email field starts with: an address to correct. */
	initialEmail?: string;
}

export function OwnerSubscribeDialog({
	open,
	onOpenChange,
	onComplete,
	planName,
	planCta,
	initialEmail = "",
}: OwnerSubscribeDialogProps) {
	const router = useRouter();
	const [isSubmitting, setIsSubmitting] = useState(false);

	// Funnel steps (SEO audit T1, CAMP-05): the form is in front of a visitor,
	// how far they get, and where they stop.
	const steps = useSignupSteps(open, planName);

	const form = useAppForm({
		...subscribeFormOptions,
		defaultValues: {
			...subscribeFormOptions.defaultValues,
			email: initialEmail,
		},
		listeners: {
			onChange: ({ formApi, fieldApi }) =>
				steps.typed(fieldApi.name, formApi.state.values),
		},
		onSubmit: async ({ value }) => {
			setIsSubmitting(true);
			steps.submitted();
			try {
				// Loaded on submit, so the pricing page ships no supabase-js
				// until a visitor signs up (2026-11-24 SEO audit S1).
				const { createClient } = await import("#lib/supabase/client");
				const supabase = createClient();
				const { email, password } = value;
				// A key only this browser holds (P0-1): the account keeps its hash,
				// and the report below carries the key, so only this browser can
				// report the sign-up to meta-capi without a session token. None
				// where ad measurement is off.
				const reportKey = await registrationReportKey();
				// The tagged links that brought this browser here, first and last
				// (P0-4); null when none did. The record_signup_attribution
				// trigger copies it to public.signup_attribution.
				const attribution = readAttribution();
				const { data, error } = await supabase.auth.signUp({
					email,
					password,
					options: {
						data: {
							planIntent: planName,
							// Whether this browser allows ad measurement now (P0-1). The
							// meta-capi function reports the account's sign-up to Meta
							// only when it did, whoever asks it to.
							ad_measurement: adTrackingAllowed(),
							// The versions this form links to (LEGAL-01). The
							// record_legal_acceptance trigger saves them.
							legal: { terms: TERMS_VERSION, privacy: PRIVACY_VERSION },
							...(reportKey ? { meta_report_key_hash: reportKey.hash } : {}),
							...(attribution ? { attribution } : {}),
						},
						// AUTH-11: /auth/confirm does not exist — the real callback route
						// is /auth/callback (handles both the PKCE `code` and token_hash
						// shapes). Inert while the auth-email-send hook overrides links,
						// but correct under default Supabase templates.
						emailRedirectTo: `${window.location.origin}/auth/callback`,
					},
				});
				if (error) throw error;

				// The account exists from here, whatever the sign-in below does,
				// so its sign-up is reported to Meta now. Only a new account: for
				// an address that already has a confirmed account, Supabase returns
				// a stand-in user with no identities. trackRegistration also skips
				// an account more than ten minutes old, and a repeat in this browser.
				const createdUser = data.user;
				if (createdUser && (createdUser.identities?.length ?? 0) > 0) {
					trackRegistration({
						userId: createdUser.id,
						createdAt: createdUser.created_at,
						accessToken: data.session?.access_token ?? null,
						reportKey: reportKey?.key ?? null,
					});
				}

				let requiresEmailConfirmation = !data.session;
				let supabaseuser_id = data.user?.id;
				if (!data.session) {
					const { data: signInData, error: signInError } =
						await supabase.auth.signInWithPassword({ email, password });
					if (!signInError) {
						requiresEmailConfirmation = false;
						supabaseuser_id = signInData.user?.id ?? supabaseuser_id;
					} else {
						const isConfirmationError =
							signInError?.code === "email_not_confirmed" ||
							(signInError?.status &&
								(signInError.status === 400 || signInError.status === 401)) ||
							(signInError?.message &&
								/confirm|email not confirmed/i.test(signInError.message));
						if (!isConfirmationError) throw signInError;
					}
				}
				steps.completed(!requiresEmailConfirmation);
				await onComplete({
					email,
					...(supabaseuser_id && { tenant_id: supabaseuser_id }),
					requiresEmailConfirmation,
				});
				form.reset();
				onOpenChange(false);
				if (requiresEmailConfirmation) {
					// The next step is in the visitor's inbox, and that page says so,
					// names the address and can send the email again. A client
					// navigation, so the sign-up's reports above are not cut off.
					storePendingConfirmationEmail(email, createdUser?.id);
					router.push("/auth/confirm-email");
				} else {
					toast.success("Account created", {
						description: "You are signed in and ready to continue.",
					});
				}
			} catch (err) {
				steps.failed(err);
				toast.error("Sign up failed", {
					description: userFacingErrorMessage(
						err,
						"Unable to complete sign up",
					),
				});
			} finally {
				setIsSubmitting(false);
			}
		},
	});

	const handleCancel = () => {
		if (!isSubmitting) {
			form.reset();
			onOpenChange(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						Join TenantFlow {planName ? `· ${planName}` : ""}
					</DialogTitle>
					<DialogDescription className="mb-0">
						Free for 14 days, no credit card. Includes up to 10 properties and
						25 units. After that, up to 3 properties and 3 units stay free, and
						bigger accounts pick a plan.
						{/* The trial has no e-sign or email reminders (config/pricing.ts),
						    so a visitor who picked a bigger plan is told. */}
						{planName && planName !== "Starter"
							? ` ${planName}'s extra features start when you pick that plan.`
							: ""}
					</DialogDescription>
				</DialogHeader>
				<form
					// The browser refuses a malformed email itself, before onSubmit.
					onInvalidCapture={() => steps.pressed(form.state.values)}
					onSubmit={(event) => {
						event.preventDefault();
						steps.pressed(form.state.values);
						form.handleSubmit();
					}}
					className="space-y-4"
				>
					<SubscribeFormFields form={form} isSubmitting={isSubmitting} />
					<SignUpAgreement />
					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							onClick={handleCancel}
							disabled={isSubmitting}
						>
							Cancel
						</Button>
						<Button
							type="submit"
							disabled={isSubmitting || form.state.isSubmitting}
						>
							{isSubmitting ? "Creating account..." : planCta || "Continue"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export default OwnerSubscribeDialog;
