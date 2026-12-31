import { StartFreeLabel } from "#components/marketing/start-free-label";
import { TrialSignupButton } from "#components/pricing/trial-signup";

export function FinalCtaSection() {
	return (
		<section className="section-spacing border-t border-border">
			<div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 lg:flex-row lg:items-end lg:justify-between lg:px-8">
				<div className="max-w-2xl">
					<h2 className="mb-4 text-balance text-3xl font-bold tracking-tight text-foreground lg:text-5xl">
						Try it with your own properties
					</h2>
					<p className="mb-0 text-lg leading-relaxed text-muted-foreground">
						The trial runs 14 days and doesn&apos;t ask for a card. After that,
						up to 3 properties and 3 units stay free.
					</p>
				</div>
				<TrialSignupButton
					location="features-final"
					plansHref="/pricing"
					size="lg"
					className="shrink-0"
				>
					<StartFreeLabel />
				</TrialSignupButton>
			</div>
		</section>
	);
}
