"use client";

import { ArrowRight, Clock } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { COMPETITORS } from "#app/compare/[competitor]/compare-data";
import { BlogCard } from "#components/blog/blog-card";
import { BlogPostBreadcrumb } from "#components/blog/blog-post-breadcrumb";
import { NewsletterSignup } from "#components/blog/newsletter-signup";
import { PageLayout } from "#components/layout/page-layout";
import { StartFreeLabel } from "#components/marketing/start-free-label";
import { TrialSignupButton } from "#components/pricing/trial-signup";
import type { BlogListItem } from "#hooks/api/query-keys/blog-keys";
import { clickTrackAttributes } from "#lib/analytics/cta-attributes";
import { BLOG_TO_COMPETITOR, BLOG_TO_RESOURCE } from "#lib/content-links";
import { categoryLabel } from "#lib/seo/blog-categories";
import { cn } from "#lib/utils";
import { headingId } from "./heading-id";
import { stripTitleHeading } from "./strip-title-heading";

/**
 * Subset of the `blogs` row actually rendered by this page. Defining the prop
 * shape locally lets the server pass the post directly without forcing the
 * caller to materialize every column on `blogs`.
 */
export type BlogPostProps = {
	post: {
		readonly title: string;
		readonly excerpt: string | null;
		readonly content: string;
		readonly featured_image: string | null;
		readonly reading_time: number | null;
		readonly published_at: string | null;
		readonly category: string | null;
	};
	slug: string;
	/** Server-rendered article body (SEO-02). */
	articleBody: ReactNode;
	/**
	 * Posts to link from this one, read on the server so the links are in the
	 * HTML crawlers read (2026-11-24 SEO audit PT-1, PT-2).
	 */
	relatedPosts: BlogListItem[];
};

/** Extract the section headings for the "On this page" nav: `## ` lines, and
 *  the `# ` lines older posts use for peer sections (MarkdownContent renders
 *  both as anchored h2s), read from the body without its opening title line.
 *  Ids come from the SAME headingId() the renderer uses, so anchors can never
 *  drift. */
function extractToc(
	content: string,
	title: string,
): { id: string; text: string }[] {
	const matches =
		stripTitleHeading(content, title).match(/^#{1,2} .+$/gm) ?? [];
	return matches.map((line) => {
		const text = line.replace(/^#{1,2} /, "").trim();
		return { id: headingId(text), text };
	});
}

export default function BlogPostPage({
	post,
	slug,
	articleBody,
	relatedPosts,
}: BlogPostProps) {
	// Hero LCP: the image must be VISIBLE in the no-JS / pre-hydration render
	// (social scrapers, non-JS crawlers, and the LCP measurement all see the
	// server HTML). `jsReady` is false during SSR + first paint, so the image
	// renders fully visible. Once the client effect runs we enable the
	// blur-up polish: if the bytes haven't decoded yet (`!imageLoaded`) the
	// blurred placeholder shows and the `onLoad` transition resolves it. If
	// they're already loaded (cached), nothing visually changes.
	const [imageLoaded, setImageLoaded] = useState(false);
	const [jsReady, setJsReady] = useState(false);
	useEffect(() => {
		setJsReady(true);
	}, []);

	const heroBlurUp = jsReady && !imageLoaded;

	// `post.category` is the raw `blogs.category` value — the kebab SLUG.
	// Use it verbatim as the category-page slug (the lower-and-dasherize is a
	// harmless no-op on an already-kebab value) and humanize it for the
	// visible chip label so it reads "Using TenantFlow", not "software-vault".
	const postCategory = post.category ?? "";
	const categorySlug = postCategory.toLowerCase().replace(/\s+/g, "-");
	const categoryDisplayLabel = postCategory ? categoryLabel(categorySlug) : "";

	const toc = extractToc(post.content, post.title);

	const competitorSlug = BLOG_TO_COMPETITOR[slug];
	const resourceSlug = BLOG_TO_RESOURCE[slug];

	return (
		<PageLayout>
			<BlogPostBreadcrumb title={post.title} category={post.category} />

			{/* Article — outer column 4xl; text content reads at 3xl (~75ch)
			    while the hero spans the full 4xl for editorial contrast. A word
			    too long for the line (a file-name pattern, a URL) breaks at the
			    edge instead of widening the page at 320px (WCAG 1.4.10). */}
			<article className="container mx-auto px-6 pb-16 max-w-4xl wrap-break-word">
				{/* Header BEFORE the hero: the generated cover already carries the
				    title, so leading with it stacked two titles back-to-back. */}
				<header className="mx-auto max-w-3xl pt-10 mb-10">
					<div className="flex flex-wrap items-center gap-3 mb-6">
						{postCategory && (
							<Link
								href={`/blog/category/${categorySlug}`}
								className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-primary-text transition-colors hover:bg-primary/15"
							>
								{categoryDisplayLabel}
							</Link>
						)}
						<span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<Clock className="size-3.5" aria-hidden="true" />
							{post.reading_time} min read
						</span>
					</div>

					<h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-foreground mb-5 leading-display">
						{post.title}
					</h1>

					<p className="text-lg lg:text-xl text-muted-foreground leading-relaxed mb-8">
						{post.excerpt}
					</p>

					<div className="flex items-center gap-3">
						<span
							aria-hidden="true"
							className="flex size-9 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
						>
							TF
						</span>
						<div>
							<div className="text-sm font-semibold text-foreground">
								TenantFlow Team
							</div>
							<div className="text-xs text-muted-foreground">
								{post.published_at
									? new Date(post.published_at).toLocaleDateString("en-US", {
											month: "long",
											day: "numeric",
											year: "numeric",
										})
									: ""}
							</div>
						</div>
					</div>
				</header>

				{/* Featured image — curated when present, otherwise the generated
				    per-post cover (/api/og/blog/[slug]; category palette +
				    slug-hashed composition) so every post has unique on-brand art. */}
				<div className="relative aspect-video overflow-hidden rounded-xl border border-border mb-12">
					<Image
						src={post.featured_image ?? `/api/og/blog/${slug}?v=5`}
						alt={post.title}
						fill
						sizes="(max-width: 768px) 100vw, 896px"
						priority
						className={cn(
							"object-cover transition-all duration-700 ease-out",
							heroBlurUp
								? "blur-sm opacity-0 scale-105"
								: "blur-none opacity-100 scale-100",
						)}
						onLoad={() => setImageLoaded(true)}
					/>
				</div>

				<div className="mx-auto max-w-3xl">
					{/* On this page — anchored to the ids MarkdownContent renders */}
					{toc.length >= 3 && (
						<nav
							aria-label="Table of contents"
							className="mb-10 rounded-xl border border-border bg-muted/40 p-5"
						>
							<p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								On this page
							</p>
							<ol className="flex flex-col gap-2 pl-0 mt-0 mb-0 [&>li]:mb-0">
								{toc.map((item) => (
									<li key={item.id}>
										<a
											href={`#${item.id}`}
											className="text-sm text-muted-foreground transition-colors hover:text-primary-text"
										>
											{item.text}
										</a>
									</li>
								))}
							</ol>
						</nav>
					)}

					{/* Article Content — server-rendered slot (SEO-02) */}
					{articleBody}
				</div>

				{competitorSlug && (
					<div className="mt-8 p-6 bg-primary/5 border border-primary/20 rounded-xl text-center">
						<p className="text-muted-foreground mb-3">
							Compare TenantFlow vs {COMPETITORS[competitorSlug]?.name}{" "}
							side-by-side
						</p>
						<Link
							href={`/compare/${competitorSlug}`}
							className="inline-flex items-center text-primary-text font-semibold hover:underline transition-colors"
						>
							See Full Comparison
							<ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
						</Link>
					</div>
				)}

				{resourceSlug && (
					<div className="mt-8 p-6 bg-muted border border-border rounded-xl text-center">
						<p className="text-muted-foreground mb-3">
							Download our free related resource
						</p>
						<Link
							href={`/resources/${resourceSlug}`}
							{...clickTrackAttributes({
								name: "resource_open",
								props: { resource: resourceSlug, from: "blog-post" },
							})}
							className="inline-flex items-center text-primary-text font-semibold hover:underline transition-colors"
						>
							View Resource
							<ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
						</Link>
					</div>
				)}

				{/* Bottom CTA Section */}
				<div className="mt-16 p-8 bg-linear-to-br from-primary/10 via-primary/5 to-transparent border border-primary/20 rounded-2xl text-center">
					{/* Styled as a heading but rendered as <p>: this bottom CTA repeats
					    on every post, so an <h3> here pollutes the heading outline
					    with non-content marketing copy. */}
					<p className="typography-h3 text-foreground mb-4">
						Ready to transform your property management?
					</p>
					<p className="text-muted-foreground mb-6">
						Centralize your portfolio with the document vault and tax-ready
						reports. Lease e-sign starts when you choose a plan.
					</p>
					<TrialSignupButton
						location="blog-post"
						plansHref="/pricing"
						size="lg"
						className="px-8"
					>
						<StartFreeLabel />
						<ArrowRight className="size-5 ml-2" />
					</TrialSignupButton>
				</div>

				{/* Newsletter Signup */}
				<div className="mt-12">
					<NewsletterSignup location="blog-post" />
				</div>

				{/* Related Articles */}
				{relatedPosts.length > 0 && (
					<section className="mt-16">
						<h2 className="text-2xl font-bold mb-6">Related Articles</h2>
						<div className="grid grid-cols-1 md:grid-cols-3 gap-6">
							{relatedPosts.map((rp) => (
								<BlogCard key={rp.id} post={rp} />
							))}
						</div>
					</section>
				)}
			</article>
		</PageLayout>
	);
}
