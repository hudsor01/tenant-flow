/**
 * Shared completion handler for the owner subscribe dialog, used by both the
 * featured and standard pricing cards.
 *
 * The dialog reports `requiresEmailConfirmation` when Supabase signup produced
 * no session (email confirmations are on and the follow-up
 * `signInWithPassword` could not authenticate yet). In that state there is no
 * Bearer token, so calling `createCheckoutSession` would 401 and surface a
 * spurious "Failed to start checkout" toast for a signup that actually
 * succeeded. Branching on the flag skips checkout entirely; the dialog then opens
 * /auth/confirm-email, which says to check the inbox. The confirmation link lands
 * the owner on /dashboard (auth/callback routes `signup` there) on the 14-day
 * trial with no card; checkout happens only if they later choose a plan. The
 * dialog writes the chosen plan to `user_metadata.planIntent`, but nothing
 * reads it.
 *
 * Extracting one handler removes the sibling-drift root cause: both cards
 * previously carried duplicated inline closures written before the flag
 * existed.
 */
export async function completeSubscribeSignup(
	payload: {
		email: string;
		tenant_id?: string;
		requiresEmailConfirmation?: boolean;
	},
	opts: {
		startCheckout: (overrides: {
			customerEmail: string;
			tenant_id?: string;
		}) => Promise<unknown>;
		closeDialog: () => void;
	},
): Promise<void> {
	if (payload.requiresEmailConfirmation) {
		opts.closeDialog();
		return;
	}
	await opts.startCheckout({
		customerEmail: payload.email,
		...(payload.tenant_id && { tenant_id: payload.tenant_id }),
	});
	opts.closeDialog();
}
