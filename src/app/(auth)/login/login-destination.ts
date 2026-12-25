/** AUTH-12: Prevent open redirect attacks including protocol-relative URLs. */
function isValidRedirect(redirect: string): boolean {
	if (!redirect.startsWith("/") || redirect.startsWith("//")) return false;
	try {
		const url = new URL(redirect, window.location.origin);
		return url.hostname === window.location.hostname;
	} catch {
		return false;
	}
}

/** Where a sign-in lands: the page's `redirect` when it is ours, else the dashboard. */
export function loginDestination(): string {
	const redirect = new URLSearchParams(window.location.search).get("redirect");
	return redirect && isValidRedirect(redirect) ? redirect : "/dashboard";
}
