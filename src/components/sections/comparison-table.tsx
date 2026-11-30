import { ArrowRight, Check, Crown, Minus, X } from "lucide-react";
import Link from "next/link";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import { ScrollRegion } from "#components/ui/scroll-region";
import { cn } from "#lib/utils";

interface ComparisonTableProps {
	className?: string;
}

type FeatureValue = boolean | string | "partial";

interface ComparisonFeature {
	name: string;
	tenantFlow: FeatureValue;
	spreadsheets: FeatureValue;
	enterprise: FeatureValue;
	description?: string;
}

const comparisonData: ComparisonFeature[] = [
	{
		name: "Monthly Cost (50 units)",
		tenantFlow: "$49/mo",
		spreadsheets: "Free*",
		enterprise: "Per-unit or tiered",
		description:
			"*Excludes your time value (Growth plan, up to 100 units). Enterprise suites price per unit or by tier, often with a unit minimum",
	},
	{
		name: "Document Vault",
		tenantFlow: true,
		spreadsheets: false,
		enterprise: "partial",
		description:
			"Per-entity storage with search, filters, and tax-season zip exports",
	},
	{
		name: "Tenant Records (no logins)",
		tenantFlow: true,
		spreadsheets: "partial",
		enterprise: false,
		description: "Landlord-only platform; tenants are records, not users",
	},
	{
		name: "Maintenance Tracking",
		tenantFlow: true,
		spreadsheets: "partial",
		enterprise: true,
	},
	{
		name: "Digital Lease Signing",
		tenantFlow: "Growth+",
		spreadsheets: false,
		enterprise: "partial",
		description: "Lease e-sign on Growth and Max plans",
	},
	{
		name: "Bulk Document Export",
		tenantFlow: true,
		spreadsheets: "partial",
		enterprise: "partial",
		description: "Zip exports for tax season",
	},
	{
		name: "Financial Reports",
		tenantFlow: true,
		spreadsheets: "partial",
		enterprise: true,
	},
	{
		name: "Responsive Web App",
		tenantFlow: true,
		spreadsheets: false,
		enterprise: true,
		description: "Desktop and mobile browsers; no app store install",
	},
];

export function ComparisonTable({ className }: ComparisonTableProps) {
	return (
		<section className={cn("section-spacing bg-muted/30", className)}>
			<div className="max-w-7xl mx-auto px-6 lg:px-8">
				<BlurFade delay={0.1}>
					<div className="text-center mb-12">
						<h2 className="text-3xl lg:text-4xl xl:text-5xl font-bold tracking-tight text-foreground mb-4">
							Why Landlords Choose{" "}
							<span className="hero-highlight">TenantFlow</span>
						</h2>
						<p className="text-muted-foreground text-lg max-w-2xl mx-auto">
							Between DIY spreadsheets and enterprise property-manager suites
						</p>
					</div>
				</BlurFade>

				<BlurFade delay={0.2}>
					<ScrollRegion className="overflow-x-auto">
						<table className="w-full min-w-160">
							<thead>
								<tr>
									<th className="text-left py-4 px-4 typography-small text-muted-foreground">
										Feature
									</th>
									<th className="py-4 px-4 text-center">
										<div className="inline-flex flex-col items-center">
											<div className="relative">
												<Crown className="absolute -top-4 left-1/2 -translate-x-1/2 size-5 text-primary fill-primary" />
												<span className="text-lg font-bold text-primary-text">
													TenantFlow
												</span>
											</div>
											<span className="text-xs text-muted-foreground">
												Landlord-only
											</span>
										</div>
									</th>
									<th className="py-4 px-4 text-center">
										<div className="flex flex-col items-center">
											<span className="typography-large text-foreground">
												Spreadsheets
											</span>
											<span className="text-xs text-muted-foreground">DIY</span>
										</div>
									</th>
									<th className="py-4 px-4 text-center">
										<div className="flex flex-col items-center">
											<span className="typography-large text-foreground">
												Enterprise suites
											</span>
											<span className="text-xs text-muted-foreground">
												For property managers
											</span>
										</div>
									</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border">
								{comparisonData.map((feature, index) => (
									<tr
										key={feature.name}
										className={cn(index % 2 === 0 ? "bg-card/50" : "")}
									>
										<td className="py-4 px-4">
											<div className="font-medium text-foreground">
												{feature.name}
											</div>
											{feature.description && (
												<div className="text-xs text-muted-foreground mt-0.5">
													{feature.description}
												</div>
											)}
										</td>
										<td className="py-4 px-4">
											<div className="flex justify-center">
												<FeatureCell value={feature.tenantFlow} highlight />
											</div>
										</td>
										<td className="py-4 px-4">
											<div className="flex justify-center">
												<FeatureCell value={feature.spreadsheets} />
											</div>
										</td>
										<td className="py-4 px-4">
											<div className="flex justify-center">
												<FeatureCell value={feature.enterprise} />
											</div>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</ScrollRegion>
				</BlurFade>

				{/* CTA */}
				<BlurFade delay={0.3}>
					<div className="mt-12 flex flex-col items-center justify-center gap-4 sm:flex-row">
						<Button size="lg" className="shadow-lg shadow-primary/20" asChild>
							<Link href="/pricing">
								See Pricing Details
								<ArrowRight className="size-5 ml-2" />
							</Link>
						</Button>
						{/* SEO audit F2: the comparison pages, from the comparison. */}
						<Button
							size="lg"
							variant="outline"
							className="h-auto min-h-10 whitespace-normal py-2 text-center"
							asChild
						>
							<Link href="/compare">
								Compare with Buildium, AppFolio and RentRedi
							</Link>
						</Button>
					</div>
				</BlurFade>
			</div>
		</section>
	);
}

function FeatureCell({
	value,
	highlight,
}: {
	value: FeatureValue;
	highlight?: boolean;
}) {
	if (typeof value === "string" && value !== "partial") {
		return (
			<span
				className={cn(
					"typography-small",
					highlight ? "text-primary-text" : "text-foreground",
				)}
			>
				{value}
			</span>
		);
	}

	if (value === true) {
		return (
			<div
				role="img"
				aria-label="Included"
				className={cn(
					"size-8 rounded-full flex-center",
					highlight ? "bg-primary/10" : "bg-success/10",
				)}
			>
				<Check
					aria-hidden="true"
					className={cn(
						"size-5",
						highlight ? "text-primary" : "text-success-text",
					)}
				/>
			</div>
		);
	}

	if (value === false) {
		return (
			<div
				role="img"
				aria-label="Not included"
				className="size-8 rounded-full bg-muted flex-center"
			>
				<X aria-hidden="true" className="size-5 text-muted-foreground" />
			</div>
		);
	}

	// partial
	return (
		<div
			role="img"
			aria-label="Partial"
			className="size-8 rounded-full bg-warning/10 flex-center"
		>
			<Minus aria-hidden="true" className="size-5 text-warning-text" />
		</div>
	);
}

export default ComparisonTable;
