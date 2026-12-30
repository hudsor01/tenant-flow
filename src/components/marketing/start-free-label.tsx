import { SignedInSwitch } from "./signed-in-switch";

/**
 * The label of a marketing button that leads to the plans. Signed out, a plan
 * button there opens the sign-up form for the no-card trial. Signed in, it opens
 * Stripe Checkout, which takes a card, so "no card" would be untrue.
 */
export function StartFreeLabel() {
	return (
		<SignedInSwitch signedOut="Start free — no card" signedIn="Choose a plan" />
	);
}
