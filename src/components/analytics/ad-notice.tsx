"use client";

import { useState } from "react";
import { PrivacyChoicesButton } from "#components/analytics/privacy-choices-button";
import { Button } from "#components/ui/button";
import { useAdNotice } from "#hooks/use-ad-notice";
import { closeAdNotice } from "#lib/analytics/ad-consent";
import { setAdTrackingAllowed } from "#lib/analytics/meta-pixel";
import { cn } from "#lib/utils";

const LINK_CLASS = "font-medium text-primary-text underline decoration-current";

/**
 * The notice about Meta's pixel, at the foot of each page it runs on until
 * the visitor answers (LEGAL-02). In the EEA, the UK and Switzerland it asks,
 * and before a yes nothing loads and no campaign record or visit ID is kept; elsewhere it says the pixel is on and how to
 * turn it off. Mounted once, in the root layout, as the page's last block.
 *
 * It is `sticky`, not `fixed`: it takes its own space at the end of the page,
 * so it never covers the footer's last links.
 */
export function AdNotice() {
	const notice = useAdNotice();
	// Where the browser refuses to store the answer, close it for this page.
	const [closed, setClosed] = useState(false);

	if (!notice || closed) return null;

	const answer = (allowed: boolean) => {
		setAdTrackingAllowed(allowed);
		setClosed(true);
	};

	return (
		<section
			aria-label="Ad measurement notice"
			className="sticky bottom-0 z-40 border-t border-border bg-background"
		>
			<div
				className={cn(
					"mx-auto flex max-w-7xl gap-3 px-6 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-8",
					notice === "ask" ? "flex-col" : "items-center justify-between",
				)}
			>
				{notice === "ask" ? (
					<>
						<p className="mb-0 text-sm text-muted-foreground">
							May we measure our ads? If you accept, Meta&apos;s pixel sets
							cookies and tells Meta which pages you view here, and your browser
							keeps the ad or link that brought you and an ID for your visit.
							You can change your answer in the footer.{" "}
							<a href="/privacy#cookies" className={LINK_CLASS}>
								How it works
							</a>
						</p>
						<div className="flex shrink-0 gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => answer(false)}
							>
								Decline
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => answer(true)}
							>
								Accept
							</Button>
						</div>
					</>
				) : (
					<>
						<p className="mb-0 text-sm text-muted-foreground">
							Meta&apos;s pixel uses cookies here to measure our ads.{" "}
							<a href="/privacy#cookies" className={LINK_CLASS}>
								How it works
							</a>
							. To turn it off, use{" "}
							<PrivacyChoicesButton className={LINK_CLASS} />.
						</p>
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="shrink-0"
							onClick={() => {
								closeAdNotice();
								setClosed(true);
							}}
						>
							OK
						</Button>
					</>
				)}
			</div>
		</section>
	);
}
