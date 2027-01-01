import Link from "next/link";
import { CurrentYear } from "#components/shared/current-year";
import { SOCIAL_PROFILES } from "#lib/social-profiles";

/**
 * Minimal app-shell footer (Session 11 P2 #16): the marketing footer is too
 * marketing-heavy for the authenticated surface; this thin row keeps Help,
 * Terms, Privacy and our social profiles reachable without dominating the
 * layout.
 *
 * No prefetch (QA 2026-11-28 API-03, D14): every owner page rendered these
 * links in the viewport, so each load prefetched three marketing pages the
 * owner rarely opens. A click still loads on demand.
 */
const FOOTER_LINKS = [
	{ href: "/help", label: "Help" },
	{ href: "/terms", label: "Terms" },
	{ href: "/privacy", label: "Privacy" },
] as const;

export function AppShellFooter() {
	return (
		<footer className="border-t border-border/60 bg-background/40 px-4 lg:px-6 py-4">
			<div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
				<p className="mb-0">
					&copy; <CurrentYear /> TenantFlow
				</p>
				<nav
					className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2"
					aria-label="App footer"
				>
					{FOOTER_LINKS.map((link) => (
						<Link
							key={link.href}
							href={link.href}
							prefetch={false}
							className="hover:text-foreground transition-colors"
						>
							{link.label}
						</Link>
					))}
					{SOCIAL_PROFILES.map((profile) => (
						<a
							key={profile.href}
							href={profile.href}
							target="_blank"
							rel="noopener"
							className="hover:text-foreground transition-colors"
						>
							{profile.label}
						</a>
					))}
				</nav>
			</div>
		</footer>
	);
}
