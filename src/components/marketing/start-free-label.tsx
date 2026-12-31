import { SignedInSwitch } from "./signed-in-switch";

/**
 * The label of a marketing button that opens the sign-up form for the no-card
 * trial, or leads to the plans, whose buttons do. Signed in, a plan opens Stripe
 * Checkout, which takes a card, so "no card" would be untrue.
 */
export function StartFreeLabel() {
	return (
		<SignedInSwitch signedOut="Start free — no card" signedIn="Choose a plan" />
	);
}
