import Link from "next/link";
import { StartFreeLabel } from "#components/marketing/start-free-label";
import { TrialSignupButton } from "#components/pricing/trial-signup";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "#components/ui/breadcrumb";
import { Button } from "#components/ui/button";
import { planFeatureCount } from "#config/plan-features";
import { planLimits } from "./feature-details-section";
import { FeatureRecording } from "./feature-recording";

export function HeroSection() {
	return (
		<section className="pb-16">
			<div className="mx-auto max-w-7xl px-6 lg:px-8">
				{/* Matches the page's BreadcrumbList JSON-LD (2026-11-24 SEO audit F3). */}
				<Breadcrumb className="pt-6 pb-8">
					<BreadcrumbList>
						<BreadcrumbItem>
							<BreadcrumbLink asChild>
								<Link href="/">Home</Link>
							</BreadcrumbLink>
						</BreadcrumbItem>
						<BreadcrumbSeparator />
						<BreadcrumbItem>
							<BreadcrumbPage>Features</BreadcrumbPage>
						</BreadcrumbItem>
					</BreadcrumbList>
				</Breadcrumb>
				{/* The H1 names the query (2026-11-24 SEO audit F9). */}
				<h1 className="mb-5 max-w-4xl text-balance text-4xl font-bold leading-tight tracking-tight text-foreground lg:text-6xl">
					Property management features for independent landlords
				</h1>
				<p className="mb-8 max-w-2xl text-lg leading-relaxed text-muted-foreground lg:text-xl">
					Rent, deposits, leases, repairs, receipts and tax time, kept in one
					place. The recordings below are the real app with sample data.
				</p>
				<div className="mb-3 flex flex-col gap-3 sm:flex-row">
					<TrialSignupButton
						location="features-hero"
						plansHref="/pricing"
						size="lg"
					>
						<StartFreeLabel />
					</TrialSignupButton>
					<Button size="lg" variant="outline" asChild>
						<a href="#all-features">See all {planFeatureCount()}</a>
					</Button>
				</div>
				<p className="mb-12 text-sm text-muted-foreground">
					14-day free trial for up to {planLimits("trial")}. After that, up to{" "}
					{planLimits("free")} stay free.
				</p>
				<FeatureRecording
					name="rent-roll"
					priority
					label="On the rent roll, two late leases are selected and marked paid by Zelle. The total owed drops from $3,100 to $0."
					className="mx-auto max-w-md sm:max-w-5xl"
				/>
			</div>
		</section>
	);
}
