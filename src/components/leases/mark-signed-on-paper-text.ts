import { formatCount } from "#lib/formatters/count";

/**
 * The confirm step's words for marking leases signed outside TenantFlow: one
 * lease from its page ("Signed on paper"), or the leases table's selected
 * drafts ("Mark signed"). One source, so the two say the same thing: the
 * lease becomes Active, and TenantFlow records no signature for it.
 */
interface MarkSignedConfirmText {
	title: string;
	description: string;
	keep: string;
}

export function markSignedConfirmText(count: number): MarkSignedConfirmText {
	if (count === 1) {
		return {
			title: "Mark this lease as signed?",
			description:
				"Use this when you and the tenant signed the lease outside TenantFlow. It becomes Active and counts toward your scheduled rent. TenantFlow records no signatures for it.",
			keep: "Keep as draft",
		};
	}
	return {
		title: `Mark ${formatCount(count, "lease")} as signed?`,
		description:
			"Use this when you and the tenants signed the leases outside TenantFlow. They become Active and count toward your scheduled rent. TenantFlow records no signatures for them.",
		keep: "Keep as drafts",
	};
}
