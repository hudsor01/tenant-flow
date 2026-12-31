import { FaqsAccordion } from "#components/faq-accordion";
import { BlurFade } from "#components/ui/blur-fade";
import { cn } from "#lib/utils";
import { TRIAL_FAQ } from "../../data/trial-faq";

interface HomeFaqProps {
	className?: string;
}

export const homeFaqs = [
	{
		question: "How long does it take to get started?",
		answer:
			"Import your properties via CSV, add tenant records, and start tracking leases the same day. 14-day free trial, no card to start, and up to 3 properties and 3 units stay free after it.",
	},
	{
		question: "What if I have fewer than 10 units?",
		answer:
			"With up to 3 properties and 3 units, TenantFlow is free after the 14-day trial: the document vault, rent tracking, leases, maintenance and expenses. Starter covers up to 10 properties and 25 units, with 5 lease e-signs a month and 10GB of document storage, at $15/month. Move up to Growth when you outgrow it.",
	},
	{
		question: "Where do I store lease PDFs and other documents?",
		answer:
			"In the document vault. Upload PDFs and images per property, lease, tenant, maintenance request, inspection, or expense. Search across your whole portfolio, filter by category and date, and bulk-download a zip when tax season hits or your CPA asks for a folder.",
	},
	{
		question: "Can I switch from my current software?",
		answer:
			"Yes. One Excel or CSV file brings in your properties, units, tenants and leases; existing lease PDFs and receipts upload directly into the document vault. Reach out to support if you want help validating an import for a non-trivial portfolio.",
	},
	TRIAL_FAQ,
];

export function HomeFaq({ className }: HomeFaqProps) {
	return (
		<section className={cn("section-spacing", className)}>
			<div className="max-w-5xl mx-auto px-6 lg:px-8">
				<BlurFade delay={0.1}>
					<div className="text-center mb-16">
						<h2 className="text-3xl lg:text-4xl xl:text-5xl font-bold tracking-tight text-foreground mb-4">
							Frequently Asked Questions
						</h2>
						<p className="text-muted-foreground text-lg">
							Everything you need to know about TenantFlow
						</p>
					</div>
				</BlurFade>

				<BlurFade delay={0.2}>
					<FaqsAccordion
						faqs={homeFaqs}
						defaultOpenIndex={0}
						trackLocation="home"
					/>
				</BlurFade>
			</div>
		</section>
	);
}

export default HomeFaq;
