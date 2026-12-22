// The Stripe billing emails in the branded layout. What they say is
// billing-email-text.ts.

import type { BillingEmailCopy } from "./billing-email-text.ts";
import {
	emailButton,
	emailHeading,
	emailLinkFallback,
	emailText,
	wrapEmailLayout,
} from "./email-layout.ts";
import { escapeHtml } from "./escape-html.ts";

/** The email's HTML. Its button opens the Billing tab in Settings. */
export function renderBillingEmail(
	copy: BillingEmailCopy,
	firstName: string | null,
	appUrl: string,
): string {
	const billingUrl = `${appUrl.replace(/\/$/, "")}/settings?tab=billing`;
	const body = [
		emailHeading(copy.heading),
		emailText(`Hi ${escapeHtml(firstName?.trim() || "there")},`),
		...copy.paragraphs.map((p) => emailText(escapeHtml(p))),
		emailButton(billingUrl, copy.ctaLabel),
		emailLinkFallback(billingUrl),
	].join("\n");
	return wrapEmailLayout(body, {
		preheader: copy.preheader,
		title: copy.subject,
	});
}
