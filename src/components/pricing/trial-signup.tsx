"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import {
	type ComponentProps,
	createContext,
	type ReactNode,
	useContext,
	useState,
} from "react";
import { Button } from "#components/ui/button";
import { useHasAuthCookie } from "#hooks/use-has-auth-cookie";
import { ctaTrackAttributes } from "#lib/analytics/cta-attributes";
import { DiagnosticError } from "#lib/diagnostic-error";
import { OwnerSubscribeDialog } from "./owner-subscribe-dialog";

const OpenTrialSignup = createContext<(() => void) | null>(null);

/**
 * Holds a marketing page's plan-free sign-up form, which every
 * `TrialSignupButton` inside it opens. The form lives here and not beside a
 * button because the floating bar unmounts when the page scrolls back up, and
 * a phone's keyboard scrolls the page.
 */
export function TrialSignupProvider({ children }: { children: ReactNode }) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	return (
		<OpenTrialSignup value={() => setOpen(true)}>
			{children}
			<OwnerSubscribeDialog
				open={open}
				onOpenChange={setOpen}
				planCta="Start free trial"
				onComplete={({ requiresEmailConfirmation }) => {
					// Otherwise the form opens the "check your email" page itself.
					if (!requiresEmailConfirmation) router.push("/dashboard");
				}}
			/>
		</OpenTrialSignup>
	);
}

interface TrialSignupButtonProps {
	/** Where the click is counted, as in `ctaTrackAttributes`. */
	location: string;
	/** The signed-out label. */
	label?: string;
	size?: ComponentProps<typeof Button>["size"];
	className?: string;
}

/**
 * "Start free", which opens the sign-up form. Signed in, a plan opens Stripe
 * Checkout, which takes a card, so it points at the plans instead. That is a
 * plain anchor: a router link to the hash already in the address does nothing.
 */
export function TrialSignupButton({
	location,
	label = "Start free",
	size,
	className,
}: TrialSignupButtonProps) {
	const openTrialSignup = useContext(OpenTrialSignup);
	if (!openTrialSignup) {
		throw new DiagnosticError(
			"TrialSignupButton needs a TrialSignupProvider above it",
		);
	}
	const hasAuthCookie = useHasAuthCookie();
	const tracking = ctaTrackAttributes(location);

	if (hasAuthCookie) {
		return (
			<Button asChild size={size} className={className}>
				<a href="#plans" {...tracking}>
					Choose a plan
					<ArrowRight className="ml-1 size-4" />
				</a>
			</Button>
		);
	}
	return (
		<Button
			type="button"
			size={size}
			className={className}
			onClick={openTrialSignup}
			{...tracking}
		>
			{label}
			<ArrowRight className="ml-1 size-4" />
		</Button>
	);
}
