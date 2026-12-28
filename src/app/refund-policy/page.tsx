import type { Metadata } from "next";
import { PageLayout } from "#components/layout/page-layout";
import { CompanyAddress } from "#components/legal/company-address";
import { JsonLdScript } from "#components/seo/json-ld-script";
import { createBreadcrumbJsonLd } from "#lib/seo/breadcrumbs";
import { createPageMetadata } from "#lib/seo/page-metadata";

export const metadata: Metadata = createPageMetadata({
	title: "Refund Policy",
	description:
		"When TenantFlow refunds a subscription payment: free trials, first payments, monthly and annual plans, and charges made by mistake.",
	path: "/refund-policy",
});

export default function RefundPolicyPage() {
	return (
		<PageLayout>
			<JsonLdScript schema={createBreadcrumbJsonLd("/refund-policy")} />
			<div className="mx-auto min-h-screen max-w-4xl px-6 lg:px-8 section-spacing">
				<h1 className="mb-8 typography-h1">Refund Policy</h1>
				<p className="mb-6 text-muted-foreground">
					Last Updated: December 28, 2026
				</p>
				<div className="prose prose-gray dark:prose-invert max-w-none">
					<section className="mb-8">
						<h2 id="free-trial" className="mb-4 typography-h3 scroll-mt-24">
							1. Free Trial
						</h2>
						<p>
							The 14-day free trial needs no payment card, so there is nothing
							to refund if you never choose a plan. If you choose a plan during
							the trial, your card is charged when the trial ends, and we email
							you before that. To avoid the charge, cancel in Settings &gt;
							Billing before the trial ends.
						</p>
					</section>
					<section className="mb-8">
						<h2 id="first-payment" className="mb-4 typography-h3 scroll-mt-24">
							2. Your First Payment
						</h2>
						<p>
							If you change your mind after your first payment, ask within 14
							days of the charge and we refund it in full. This covers a trial
							you meant to cancel. The refund ends your subscription.
						</p>
					</section>
					<section className="mb-8">
						<h2 id="monthly-plans" className="mb-4 typography-h3 scroll-mt-24">
							3. Monthly Plans
						</h2>
						<p>
							You can cancel at any time in Settings &gt; Billing. You keep your
							plan until the end of the month you paid for, and you are not
							charged again. After the first payment&apos;s 14 days, we do not
							refund part of a month.
						</p>
					</section>
					<section className="mb-8">
						<h2 id="annual-plans" className="mb-4 typography-h3 scroll-mt-24">
							4. Annual Plans
						</h2>
						<p>
							You can cancel at any time in Settings &gt; Billing. You keep your
							plan until the end of the year you paid for, and you are not
							charged again. If a plan renews for another year and you did not
							want it to, ask within 14 days of that charge and we refund it in
							full. After that, we do not refund part of a year.
						</p>
					</section>
					<section className="mb-8">
						<h2
							id="accidental-charges"
							className="mb-4 typography-h3 scroll-mt-24"
						>
							5. Charges Made by Mistake
						</h2>
						<p>
							If we charged you twice, charged the wrong amount, or charged you
							after your subscription ended, we refund the mistaken amount in
							full, whenever you tell us.
						</p>
					</section>
					<section className="mb-8">
						<h2 id="how-to-ask" className="mb-4 typography-h3 scroll-mt-24">
							6. How to Ask
						</h2>
						<p>
							Email{" "}
							<a
								href="mailto:support@tenantflow.app"
								className="text-primary-text underline"
							>
								support@tenantflow.app
							</a>{" "}
							from the address on your account, with the date and amount of the
							charge. Refunds go back to the card you paid with, through Stripe,
							and include any sales tax on the refunded amount. Banks usually
							take 5 to 10 business days to show a refund.
						</p>
					</section>
					<section className="mb-8">
						<h2 id="your-rights" className="mb-4 typography-h3 scroll-mt-24">
							7. Your Legal Rights
						</h2>
						<p>
							This policy does not limit any refund right the law gives you. It
							is part of our{" "}
							<a href="/terms" className="text-primary-text underline">
								Terms of Service
							</a>
							.
						</p>
					</section>
					<section className="mb-8">
						<h2 id="contact" className="mb-4 typography-h3 scroll-mt-24">
							8. Contact Information
						</h2>
						<div className="mt-4 rounded-lg bg-muted p-6">
							<p className="mt-0 mb-2">
								<strong>Email:</strong>{" "}
								<a
									href="mailto:support@tenantflow.app"
									className="text-primary-text underline"
								>
									support@tenantflow.app
								</a>
							</p>
							<CompanyAddress />
						</div>
					</section>
				</div>
			</div>
		</PageLayout>
	);
}
