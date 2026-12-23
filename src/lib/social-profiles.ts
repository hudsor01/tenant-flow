/**
 * The social profiles TenantFlow owns, linked from both footers and listed as
 * `sameAs` in the Organization data. Only our own accounts belong here: a
 * `sameAs` pointing at someone else's account merges two entities (owner D-04,
 * 2026-11-25). There is no TenantFlow X/Twitter or LinkedIn account.
 */
export const SOCIAL_PROFILES: ReadonlyArray<{ label: string; href: string }> = [
	{ label: "Facebook", href: "https://www.facebook.com/tenantflowapp" },
	{ label: "YouTube", href: "https://www.youtube.com/@tenantflowapp" },
];
