import { ArrowRight, Calendar, Star, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RelatedArticles } from "#components/blog/related-articles";
import { CompareBreadcrumb } from "#components/compare/compare-breadcrumb";
import { PageLayout } from "#components/layout/page-layout";
import { LeadCaptureModal } from "#components/marketing/lead-capture-modal";
import { StartFreeLabel } from "#components/marketing/start-free-label";
import { StickyConversionCta } from "#components/marketing/sticky-conversion-cta";
import { TrialSignupButton } from "#components/pricing/trial-signup";
import { JsonLdScript } from "#components/seo/json-ld-script";
import { Button } from "#components/ui/button";
import { getSiteUrl } from "#lib/generate-metadata";
import { createBreadcrumbJsonLd } from "#lib/seo/breadcrumbs";
import { compareCard, ogCardAlt } from "#lib/seo/og-cards";
import { COMPETITORS, VALID_COMPETITORS } from "./compare-data";
import {
	BottomCta,
	FeatureTable,
	formatCheckedMonth,
	PricingComparison,
	WhySwitchSection,
} from "./compare-sections";

// ISR — competitor data is static; 1h revalidate keeps cards/copy edits live
// without a redeploy.
export const revalidate = 3600;

interface PageProps {
	params: Promise<{ competitor: string }>;
}

export function generateStaticParams() {
	return VALID_COMPETITORS.map((competitor) => ({ competitor }));
}

export async function generateMetadata({
	params,
}: PageProps): Promise<Metadata> {
	const { competitor: slug } = await params;
	const data = COMPETITORS[slug];
	if (!data) return {};

	const baseUrl = getSiteUrl();
	const ogImageUrl = `${baseUrl}/api/og/compare/${slug}`;

	return {
		// `title.absolute` opts out of the parent template, which would add a
		// second brand. The year is the one the prices were read in (B11/A9).
		title: {
			absolute: `TenantFlow vs ${data.name} (${data.checkedAt.slice(0, 4)}): Pricing & Features`,
		},
		description: data.metaDescription,
		alternates: { canonical: `${baseUrl}/compare/${slug}` },
		openGraph: {
			title: `TenantFlow vs ${data.name}`,
			description: data.metaDescription,
			url: `${baseUrl}/compare/${slug}`,
			// `type: 'article'` would require og:article:published_time,
			// og:article:author, og:article:section per OGP. The page is
			// a static comparison landing surface — it's not a published
			// article — so `website` is the honest type. Setting
			// `siteName` explicitly so it doesn't depend on parent merge.
			type: "website",
			siteName: "TenantFlow",
			images: [
				{
					url: ogImageUrl,
					width: 1200,
					height: 630,
					alt: ogCardAlt(compareCard(data.name)),
				},
			],
		},
		twitter: {
			card: "summary_large_image",
			title: `TenantFlow vs ${data.name}`,
			description: data.metaDescription,
			images: [ogImageUrl],
		},
	};
}

export default async function ComparePage({ params }: PageProps) {
	const { competitor: slug } = await params;
	const data = COMPETITORS[slug];

	if (!data) notFound();

	const ratings = [
		{ site: "Capterra", value: data.capterra },
		{ site: "G2", value: data.g2 },
	].filter((rating): rating is { site: string; value: string } =>
		Boolean(rating.value),
	);

	// Single SoftwareApplication schema for THIS page's primary entity
	// (TenantFlow). The competitor isn't our product — emitting a second
	// SoftwareApplication for them on the same URL split rich-result
	// eligibility and gave Google two competing primary entities. The
	// comparison itself is captured by the BreadcrumbList + the on-page
	// content. Root layout already emits sitewide Organization +
	// SoftwareApplication, so don't duplicate that here either.
	const breadcrumbSchema = createBreadcrumbJsonLd(`/compare/${slug}`, {
		[slug]: `TenantFlow vs ${data.name}`,
	});

	// Find sibling competitors so the related-comparison block has cross-links.
	const otherCompetitors = VALID_COMPETITORS.filter((c) => c !== slug).map(
		(c) => ({
			slug: c,
			name: COMPETITORS[c]?.name ?? c,
		}),
	);

	return (
		<PageLayout>
			<JsonLdScript schema={breadcrumbSchema} />

			<CompareBreadcrumb competitorName={data.name} />

			{/* Hero */}
			<section className="section-spacing">
				<div className="max-w-4xl mx-auto px-6 lg:px-8 text-center">
					<p className="text-sm font-semibold uppercase tracking-wider text-primary-text mb-4">
						{data.tagline}
					</p>
					<h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-foreground mb-6 leading-tight">
						TenantFlow vs {data.name}
					</h1>
					<p className="text-xl text-muted-foreground leading-relaxed max-w-2xl mx-auto mb-8">
						{data.heroSubtitle}
					</p>
					<div className="flex flex-col sm:flex-row gap-4 justify-center">
						<TrialSignupButton
							location="compare-hero"
							plansHref="/pricing"
							size="lg"
							className="px-8"
						>
							<StartFreeLabel />
							<ArrowRight className="size-5 ml-2" />
						</TrialSignupButton>
						<Button size="lg" variant="outline" asChild>
							<Link href="#comparison">See Full Comparison</Link>
						</Button>
					</div>
				</div>
			</section>

			{/* Quick Stats. The columns step on the section's own width, never
			    the viewport's, and each tile holds its figure on one line: a
			    figure is 20px until its tile holds 4.5/5 (2,236 reviews) at 24px
			    (229.75px in 14.5rem), and two columns start where two tiles do.
			    Four never fit in max-w-4xl: four columns left each tile 140px,
			    where the review counts broke onto three lines and Landlord-only
			    onto two (and past its tile below 384px) (66.2-39 fix round 4,
			    Part 8d). A competitor with no listing on a site gets no tile for
			    it, rather than a "--" placeholder (R1). */}
			<section className="pb-16">
				<div className="@container/compare-stats max-w-4xl mx-auto px-6 lg:px-8">
					<div className="grid grid-cols-1 @min-[36.75rem]/compare-stats:grid-cols-2 gap-6">
						{ratings.map((rating) => (
							<div
								key={rating.site}
								className="@container/compare-stat text-center p-6 rounded-xl border border-border bg-background"
							>
								<Star className="size-6 text-primary mx-auto mb-2" />
								<p className="whitespace-nowrap text-xl @min-[14.5rem]/compare-stat:text-2xl font-bold text-foreground">
									{rating.value}
								</p>
								<p className="mb-0 text-sm text-muted-foreground">
									{data.name} {rating.site}
								</p>
							</div>
						))}
						<div className="@container/compare-stat text-center p-6 rounded-xl border border-border bg-background">
							<Calendar className="size-6 text-primary mx-auto mb-2" />
							<p className="whitespace-nowrap text-xl @min-[14.5rem]/compare-stat:text-2xl font-bold text-foreground">
								{data.founded}
							</p>
							<p className="mb-0 text-sm text-muted-foreground">
								{data.name} Founded
							</p>
						</div>
						<div className="@container/compare-stat text-center p-6 rounded-xl border border-border bg-background">
							<Users className="size-6 text-primary mx-auto mb-2" />
							<p className="whitespace-nowrap text-xl @min-[14.5rem]/compare-stat:text-2xl font-bold text-foreground">
								Landlord-only
							</p>
							<p className="mb-0 text-sm text-muted-foreground">
								TenantFlow positioning
							</p>
						</div>
					</div>
					{ratings.length > 0 ? (
						<p className="mt-4 mb-0 text-center text-sm text-muted-foreground">
							Ratings as of {formatCheckedMonth(data.ratingsCheckedAt)}, from{" "}
							{ratings.map((rating) => rating.site).join(" and ")}
						</p>
					) : null}
				</div>
			</section>

			<PricingComparison data={data} />
			<FeatureTable data={data} />
			<WhySwitchSection data={data} />

			{otherCompetitors.length > 0 && (
				<section className="section-spacing border-t border-border">
					<div className="max-w-4xl mx-auto px-6 lg:px-8">
						<h2 className="text-2xl font-bold text-foreground mb-2">
							Compare TenantFlow to other tools
						</h2>
						<p className="text-muted-foreground mb-6">
							Evaluating more than one option? See how TenantFlow stacks up
							against these products too.
						</p>
						<ul className="grid grid-cols-1 gap-3 pl-0 mt-0 mb-0 [&>li]:mb-0 sm:grid-cols-2">
							{otherCompetitors.map(({ slug: otherSlug, name }) => (
								<li key={otherSlug}>
									<Link
										href={`/compare/${otherSlug}`}
										className="flex items-center justify-between rounded-lg border border-border bg-background px-4 py-3 hover:border-primary"
									>
										<span className="font-medium">TenantFlow vs {name}</span>
										<ArrowRight className="size-4 text-muted-foreground" />
									</Link>
								</li>
							))}
						</ul>
					</div>
				</section>
			)}

			{data.blogSlug ? (
				<RelatedArticles
					slugs={[data.blogSlug]}
					title="Read the Full Comparison"
				/>
			) : null}
			<BottomCta />
			<StickyConversionCta
				secondaryHref="#comparison"
				secondaryLabel="See comparison"
			/>
			<LeadCaptureModal />
		</PageLayout>
	);
}
