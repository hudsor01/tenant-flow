import { cn } from "#lib/utils";

const LINK_CLASS = "text-primary-text underline decoration-current";

/**
 * What a person agrees to by creating an account (LEGAL-01), shown at each of
 * the two places that create one: the pricing page's sign-up dialog and Google
 * sign-in. The links open a new tab, so a half-filled form is not lost.
 */
export function SignUpAgreement({ className }: { className?: string }) {
	return (
		<p className={cn("mb-4 text-xs text-muted-foreground", className)}>
			By creating an account, you agree to the{" "}
			<a href="/terms" target="_blank" rel="noopener" className={LINK_CLASS}>
				Terms of Service
			</a>{" "}
			and{" "}
			<a href="/privacy" target="_blank" rel="noopener" className={LINK_CLASS}>
				Privacy Policy
			</a>
			.
		</p>
	);
}
