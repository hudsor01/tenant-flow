import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RelatedArticles } from "#components/blog/related-articles";
import { PageLayout } from "#components/layout/page-layout";
import { StartFreeLabel } from "#components/marketing/start-free-label";
import { LastReviewed } from "#components/resources/last-reviewed";
import { JsonLdScript } from "#components/seo/json-ld-script";
import { PrintButton } from "#components/shared/print-button";
import { Button } from "#components/ui/button";
import { ctaTrackAttributes } from "#lib/analytics/cta-attributes";
import { RESOURCE_TO_BLOGS } from "#lib/content-links";
import { createBreadcrumbJsonLd } from "#lib/seo/breadcrumbs";
import { createPageMetadata } from "#lib/seo/page-metadata";
import { createResourcePageJsonLd } from "#lib/seo/resource-schema";
import {
	deductionCategories,
	scheduleLinesLabel,
	TAX_DATA_CHECKED_AT,
	TAX_TRACKER_PUBLISHED_AT,
	TAX_YEAR,
} from "./tax-deduction-data";

const DESCRIPTION =
	"Free printable tax deduction tracker for landlords. Categorized by IRS Schedule E with common deductions, examples, and space to track amounts year-round.";

export const metadata: Metadata = createPageMetadata({
	title: "Landlord Tax Deduction Tracker (Schedule E)",
	description: DESCRIPTION,
	path: "/resources/landlord-tax-deduction-tracker",
	ogCard: "landlord-tax-deduction-tracker",
});

export default function TaxDeductionTrackerPage() {
	return (
		<PageLayout>
			<JsonLdScript
				schema={createBreadcrumbJsonLd(
					"/resources/landlord-tax-deduction-tracker",
				)}
			/>
			<JsonLdScript
				schema={createResourcePageJsonLd({
					name: "Landlord Tax Deduction Tracker",
					path: "/resources/landlord-tax-deduction-tracker",
					description: DESCRIPTION,
					datePublished: TAX_TRACKER_PUBLISHED_AT,
					dateModified: TAX_DATA_CHECKED_AT,
				})}
			/>
			<style
				dangerouslySetInnerHTML={{
					__html: `
						@media print {
							nav, footer, .print\\:hidden { display: none !important; }
							body { font-size: 10px; }
							.page-break { page-break-before: always; }
							table { page-break-inside: avoid; }
						}
					`,
				}}
			/>

			<div className="max-w-4xl mx-auto px-6 lg:px-8 section-spacing">
				<div className="flex items-center justify-between mb-8 print:hidden">
					<Link
						href="/resources"
						className="inline-flex items-center text-muted-foreground hover:text-foreground transition-colors"
					>
						<ArrowLeft className="size-4 mr-2" />
						Back to Resources
					</Link>
					<PrintButton resource="tax-deduction-tracker" />
				</div>

				<header className="mb-12 text-center">
					<p className="text-sm font-semibold uppercase tracking-wider text-primary-text mb-3">
						Free Resource
					</p>
					<h1 className="text-4xl font-bold text-foreground mb-4">
						Landlord Tax Deduction Tracker
					</h1>
					<p className="text-lg text-muted-foreground max-w-2xl mx-auto">
						Track every deductible expense year-round. Organized by IRS Schedule
						E categories with common deductions, examples, and space to record
						your amounts.
					</p>
					<LastReviewed
						reviewedAt={TAX_DATA_CHECKED_AT}
						suffix={` for tax year ${TAX_YEAR}`}
					/>
				</header>

				{/* A plain-language summary above the tables (SEO audit X13),
				    every statement matching tax-deduction-data.ts. */}
				<section className="mb-12">
					<h2 className="text-xl font-bold text-foreground mb-4">
						Common rental property tax deductions
					</h2>
					<p className="mb-0 leading-relaxed text-muted-foreground">
						Most of what you spend to run a rental is deducted on Schedule E in
						the year you pay it: mortgage interest (not principal), property
						taxes, insurance, the utilities you pay, cleaning and lawn care,
						repairs that restore something to working order, management, legal
						and accounting fees, advertising, and travel to the property.
						Improvements that add value or extend the property&apos;s life, such
						as a new roof or HVAC system, are not deducted at once: you recover
						them through depreciation, over 27.5 years like the building, unless
						a safe harbor lets you deduct them in full. The land is never
						depreciated. The tables below put each deduction on its {TAX_YEAR}{" "}
						Schedule E line, with an example.
					</p>
				</section>

				{/* Important notice */}
				<div className="rounded-xl border border-warning/20 bg-warning/10 p-6 mb-12">
					<p className="mb-0 text-sm text-warning-text">
						<strong>Disclaimer:</strong> This tracker is for informational
						purposes only and does not constitute tax advice. Consult a
						qualified tax professional for advice specific to your situation.
						Line numbers and rates are for tax year {TAX_YEAR}; tax laws change
						annually, so verify current rules with the IRS or your CPA.
					</p>
				</div>

				{/* Property info section */}
				<section className="mb-12">
					<h2 className="text-xl font-bold text-foreground mb-4">
						Property Information
					</h2>
					<div className="grid grid-cols-2 gap-4 rounded-xl border border-border p-6">
						<div>
							<p className="text-sm text-muted-foreground mb-1">
								Property Address
							</p>
							<div className="border-b border-dashed border-muted-foreground/30 pb-2 min-h-8" />
						</div>
						<div>
							<p className="text-sm text-muted-foreground mb-1">Tax Year</p>
							<div className="border-b border-dashed border-muted-foreground/30 pb-2 min-h-8" />
						</div>
						<div>
							<p className="text-sm text-muted-foreground mb-1">
								Date Placed in Service
							</p>
							<div className="border-b border-dashed border-muted-foreground/30 pb-2 min-h-8" />
						</div>
						<div>
							<p className="text-sm text-muted-foreground mb-1">
								Building Basis (cost excluding land)
							</p>
							<div className="border-b border-dashed border-muted-foreground/30 pb-2 min-h-8" />
						</div>
					</div>
				</section>

				{/* Deduction categories */}
				<div className="space-y-12">
					{deductionCategories.map((cat, ci) => (
						<section
							key={cat.category}
							className={ci > 0 && ci % 2 === 0 ? "page-break" : undefined}
						>
							<div className="flex items-baseline justify-between mb-4">
								<h2 className="text-xl font-bold text-foreground">
									{cat.category}
								</h2>
								<span className="text-sm text-muted-foreground">
									{scheduleLinesLabel(cat)}
								</span>
							</div>
							{cat.note ? (
								<p className="mb-4 text-sm text-muted-foreground">{cat.note}</p>
							) : null}
							<div className={`rounded-xl border ${cat.color} overflow-hidden`}>
								<table className="w-full">
									<thead>
										<tr className={cat.headerColor}>
											<th className="p-3 text-left text-sm font-semibold w-28 sm:w-44">
												Deduction
											</th>
											<th className="p-3 text-left text-sm font-semibold">
												Description
											</th>
											<th className="p-3 text-right text-sm font-semibold w-16 sm:w-28">
												Amount
											</th>
										</tr>
									</thead>
									<tbody>
										{cat.items.map((item, i) => (
											<tr
												key={i}
												className={
													i % 2 === 0 ? "bg-background/50" : "bg-background/80"
												}
											>
												<td className="p-3 text-sm font-medium text-foreground align-top">
													<p className="mb-0">{item.deduction}</p>
													<p className="text-xs mt-1 mb-0 font-normal text-muted-foreground">
														Line {item.line}
													</p>
												</td>
												<td className="p-3 text-sm text-muted-foreground align-top">
													<p className="mb-0">{item.description}</p>
													<p className="text-xs mt-1 mb-0 italic">
														e.g. {item.example}
													</p>
												</td>
												<td className="p-3 text-right align-top">
													<span className="text-sm text-muted-foreground">
														$
													</span>
													<span className="inline-block w-10 sm:w-20 border-b border-dashed border-muted-foreground/30" />
												</td>
											</tr>
										))}
										<tr className={cat.headerColor}>
											<td
												colSpan={2}
												className="p-3 text-sm font-bold text-right"
											>
												Category Total:
											</td>
											<td className="p-3 text-right">
												<span className="text-sm font-bold">$</span>
												<span className="inline-block w-10 sm:w-20 border-b-2 border-current" />
											</td>
										</tr>
									</tbody>
								</table>
							</div>
						</section>
					))}
				</div>

				{/* Grand total */}
				<section className="mt-12 page-break">
					<div className="rounded-xl border-2 border-primary bg-primary/5 p-8">
						<div className="flex items-center justify-between">
							<h2 className="text-2xl font-bold text-foreground">
								Total Deductions
							</h2>
							<div className="text-right">
								<span className="text-2xl font-bold text-primary-text">$</span>
								<span className="inline-block w-32 border-b-2 border-primary ml-1" />
							</div>
						</div>
						<p className="text-sm text-muted-foreground mt-4 mb-0">
							Enter each expense on its Schedule E line, in the column for this
							property; line 20 is the total. Keep receipts for at least 3 years
							after you file. Keep purchase, improvement and depreciation
							records until 3 years after you file the return for the year you
							sell the property.
						</p>
					</div>
				</section>

				<RelatedArticles
					slugs={RESOURCE_TO_BLOGS["landlord-tax-deduction-tracker"] ?? []}
					title="Related Blog Posts"
				/>

				{/* Footer CTA */}
				<div className="mt-12 text-center print:hidden">
					<p className="text-muted-foreground mb-4">
						Log repair expenses and export your financial reports with
						TenantFlow
					</p>
					<Button asChild>
						<Link
							href="/pricing"
							{...ctaTrackAttributes("resource-tax-tracker")}
						>
							<StartFreeLabel />
						</Link>
					</Button>
				</div>
			</div>
		</PageLayout>
	);
}
