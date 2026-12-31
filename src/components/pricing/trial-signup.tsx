"use client";

import { ArrowRight } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	type ComponentProps,
	type ReactNode,
	useContext,
	useState,
} from "react";
import { Button } from "#components/ui/button";
import { useHasAuthCookie } from "#hooks/use-has-auth-cookie";
import { ctaTrackAttributes } from "#lib/analytics/cta-attributes";
import { OpenTrialSignup, useOpenTrialSignup } from "./open-trial-signup";

// The form and its validation load after hydration, not in the page's initial
// JavaScript.
const importSignupForm = () =>
	import("./owner-subscribe-dialog").then((m) => m.OwnerSubscribeDialog);
const OwnerSubscribeDialog = dynamic(importSignupForm, { ssr: false });

/**
 * Fetches the form ahead of a likely click. A failed fetch is left to the
 * click, which asks again.
 */
export const preloadSignupForm = () => {
	importSignupForm().catch(() => undefined);
};

/**
 * Holds a marketing page's plan-free sign-up form, which every
 * `TrialSignupButton` inside it opens. The form lives here and not beside a
 * button because the floating bar unmounts when the page scrolls back up, and
 * a phone's keyboard scrolls the page.
 *
 * The form is mounted closed from the start, so a click rarely waits.
 * `onDemand` leaves its 150 KB off the page until a button is reached for.
 * Inside another provider it adds nothing, so a page has one form.
 */
export function TrialSignupProvider({
	children,
	onDemand = false,
}: {
	children: ReactNode;
	onDemand?: boolean;
}) {
	const router = useRouter();
	const outer = useContext(OpenTrialSignup);
	// null: not mounted yet.
	const [open, setOpen] = useState<boolean | null>(onDemand ? null : false);
	if (outer) return children;
	return (
		<OpenTrialSignup value={() => setOpen(true)}>
			{children}
			{open === null ? null : (
				<OwnerSubscribeDialog
					open={open}
					onOpenChange={setOpen}
					planCta="Start free trial"
					onComplete={({ requiresEmailConfirmation }) => {
						// Otherwise the form opens the "check your email" page itself.
						if (!requiresEmailConfirmation) router.push("/dashboard");
					}}
				/>
			)}
		</OpenTrialSignup>
	);
}

interface TrialSignupButtonProps {
	/** Where the click is counted, as in `ctaTrackAttributes`. */
	location: string;
	/** The signed-out label. */
	label?: string;
	size?: ComponentProps<typeof Button>["size"];
	variant?: ComponentProps<typeof Button>["variant"];
	className?: string;
	/** Takes the place of the label and arrow, signed in or not. */
	children?: ReactNode;
	/** Where the plans are, for a signed-in visitor. */
	plansHref?: string;
}

/**
 * "Start free", which opens the sign-up form. Signed in, a plan opens Stripe
 * Checkout, which takes a card, so it points at the plans instead. On their own
 * page that is a plain anchor: a router link to the hash already in the address does nothing.
 */
export function TrialSignupButton({
	location,
	label = "Start free",
	size,
	variant,
	className,
	children,
	plansHref = "#plans",
}: TrialSignupButtonProps) {
	const openTrialSignup = useOpenTrialSignup();
	const hasAuthCookie = useHasAuthCookie();
	const tracking = ctaTrackAttributes(location);

	if (hasAuthCookie) {
		const PlansLink = plansHref.startsWith("#") ? "a" : Link;
		return (
			<Button asChild size={size} variant={variant} className={className}>
				<PlansLink href={plansHref} {...tracking}>
					{children ?? (
						<>
							Choose a plan
							<ArrowRight className="ml-1 size-4" />
						</>
					)}
				</PlansLink>
			</Button>
		);
	}
	return (
		<Button
			type="button"
			size={size}
			variant={variant}
			className={className}
			onClick={openTrialSignup}
			onPointerEnter={preloadSignupForm}
			{...tracking}
		>
			{children ?? (
				<>
					{label}
					<ArrowRight className="ml-1 size-4" />
				</>
			)}
		</Button>
	);
}
