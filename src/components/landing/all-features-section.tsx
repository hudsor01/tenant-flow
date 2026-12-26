import { Check } from "lucide-react";
import Link from "next/link";
import { Badge } from "#components/ui/badge";
import {
	PLAN_FEATURES,
	planFeatureCount,
	planNote,
} from "#config/plan-features";

/**
 * Every feature, by area, with the plan it needs when not every plan has it.
 * Reads the list the pricing page's comparison table reads.
 */
export function AllFeaturesSection() {
	return (
		<section id="all-features" className="scroll-mt-24 section-spacing">
			<div className="mx-auto max-w-7xl px-6 lg:px-8">
				<h2 className="mb-4 text-center text-3xl font-bold tracking-tight text-foreground lg:text-4xl">
					Everything you get
				</h2>
				<p className="mx-auto mb-12 max-w-2xl text-center text-lg text-muted-foreground">
					All {planFeatureCount()}, by area. Every plan includes them unless a
					label says otherwise.
				</p>
				<div className="columns-1 gap-6 md:columns-2 lg:columns-3">
					{PLAN_FEATURES.map((group) => (
						<div
							key={group.category}
							className="card-standard mb-6 break-inside-avoid p-6"
						>
							<h3 className="mb-4 text-lg font-semibold text-foreground">
								{group.category}
							</h3>
							<ul className="m-0 flex list-none flex-col gap-4 pl-0 [&>li]:mb-0">
								{group.features.map((feature) => {
									const note = planNote(feature);
									return (
										<li key={feature.name} className="flex items-start gap-3">
											<Check
												aria-hidden="true"
												className="mt-0.5 size-4 shrink-0 text-primary"
											/>
											<div className="min-w-0">
												<p className="mb-0 text-sm font-medium text-foreground">
													{feature.name}
												</p>
												<p className="mb-0 text-sm text-muted-foreground">
													{feature.detail}
												</p>
												{note && (
													<Badge
														variant="secondary"
														className="mt-1.5 whitespace-normal"
													>
														{note}
													</Badge>
												)}
											</div>
										</li>
									);
								})}
							</ul>
						</div>
					))}
				</div>
				<p className="mb-0 mt-6 text-center text-muted-foreground">
					<Link
						href="/pricing"
						className="text-primary-text underline underline-offset-4 hover:no-underline"
					>
						Compare the plans side by side
					</Link>
				</p>
			</div>
		</section>
	);
}
