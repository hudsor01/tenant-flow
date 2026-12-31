import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FaqsAccordion } from "#components/faq-accordion";
import { PageLayout } from "#components/layout/page-layout";
import { StickyConversionCta } from "#components/marketing/sticky-conversion-cta";
import { HeroSection } from "#components/sections/hero-section";
import { JsonLdScript } from "#components/seo/json-ld-script";
import { Button } from "#components/ui/button";
import { contactTrackAttributes } from "#lib/analytics/cta-attributes";
import { createBreadcrumbJsonLd } from "#lib/seo/breadcrumbs";
import { faqAnchor } from "#lib/seo/faq-anchor";
import { createFaqJsonLd } from "#lib/seo/faq-schema";
import { createPageMetadata } from "#lib/seo/page-metadata";
import { faqData } from "../../data/faqs";

// ISR — faq content is static; 1h revalidate covers copy edits.
export const revalidate = 3600;

export const metadata: Metadata = createPageMetadata({
	title: "TenantFlow FAQ: Leases, Documents, Billing & Security",
	description:
		"Answers about TenantFlow's document vault, lease e-signing, tenant records, security, trials and billing, for independent landlords.",
	path: "/faq",
	ogCard: "faq",
});

export default function FAQPage() {
	const faqCategories = faqData;

	const allQuestions = faqCategories.flatMap((category) => category.questions);

	return (
		<PageLayout>
			<JsonLdScript
				schema={createFaqJsonLd(
					allQuestions.map((q) => ({ question: q.question, answer: q.answer })),
				)}
			/>
			<JsonLdScript schema={createBreadcrumbJsonLd("/faq")} />
			<HeroSection
				title="TenantFlow"
				titleHighlight="FAQ"
				subtitle="How TenantFlow handles documents, e-signing, tenant records, security, and billing. If anything is missing, talk to our team."
				primaryCta={{
					label: "See Pricing",
					href: "/pricing",
				}}
				secondaryCta={{
					label: "Contact us",
					href: "/contact",
					trackLocation: "faq-hero",
				}}
				trustSignals="14-day free trial • Document vault • Lease e-sign once you choose a plan"
			/>
			<section className="section-spacing">
				<div className="max-w-4xl mx-auto px-6 lg:px-8">
					{faqCategories.length === 0 && (
						<div className="py-8 text-center text-muted-foreground">
							No FAQs available at the moment. Please check back later.
						</div>
					)}
					{faqCategories.length > 0 && (
						// Q7: a contents list of the groups.
						<nav aria-label="FAQ topics" className="mb-12">
							<ul className="m-0 flex flex-wrap justify-center gap-x-6 gap-y-2 pl-0 [&>li]:mb-0">
								{faqCategories.map((category) => (
									<li key={category.category}>
										<a
											href={`#${faqAnchor(category.category)}`}
											className="text-sm text-primary-text underline underline-offset-4 hover:no-underline"
										>
											{category.category}
										</a>
									</li>
								))}
							</ul>
						</nav>
					)}
					{faqCategories.length > 0 &&
						faqCategories.map((category) => (
							<FaqsAccordion
								key={category.category}
								category={category.category}
								faqs={category.questions}
								defaultOpenIndex={null}
								trackLocation="faq"
							/>
						))}
				</div>
			</section>
			<section className="section-spacing bg-primary">
				<div className="max-w-4xl mx-auto px-6 lg:px-8 text-center">
					<h2 className="typography-h1 text-primary-foreground mb-4">
						Still have questions?
					</h2>
					<p className="text-xl text-primary-foreground mb-8">
						Talk to our team about your portfolio, the document vault, and which
						plan tier fits.
					</p>
					<div className="flex flex-col sm:flex-row gap-4 justify-center">
						<Button
							asChild
							size="lg"
							variant="secondary"
							className="px-8 focus-visible:ring-primary-foreground/80"
						>
							<Link href="/contact" {...contactTrackAttributes("faq-bottom")}>
								Contact us
								<ArrowRight className="size-5 ml-2" />
							</Link>
						</Button>
						<Button
							asChild
							size="lg"
							variant="outline"
							className="px-8 bg-transparent text-primary-foreground border-primary-foreground/50 hover:bg-primary-foreground hover:text-primary-text dark:bg-transparent dark:border-primary-foreground/50 dark:hover:bg-primary-foreground dark:hover:text-primary-text focus-visible:border-primary-foreground focus-visible:ring-primary-foreground/80"
						>
							<Link href="/pricing">View Pricing</Link>
						</Button>
					</div>
				</div>
			</section>
			<StickyConversionCta />
		</PageLayout>
	);
}
