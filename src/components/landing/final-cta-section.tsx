import Link from "next/link";
import { StartFreeLabel } from "#components/marketing/start-free-label";
import { Button } from "#components/ui/button";
import { ctaTrackAttributes } from "#lib/analytics/cta-attributes";

export function FinalCtaSection() {
	return (
		<section className="section-spacing border-t border-border">
			<div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 lg:flex-row lg:items-end lg:justify-between lg:px-8">
				<div className="max-w-2xl">
					<h2 className="mb-4 text-balance text-3xl font-bold tracking-tight text-foreground lg:text-5xl">
						Try it with your own properties
					</h2>
					<p className="mb-0 text-lg leading-relaxed text-muted-foreground">
						The trial runs 14 days and doesn&apos;t ask for a card. Import a CSV
						file or add one property to start.
					</p>
				</div>
				<Button size="lg" className="shrink-0" asChild>
					<Link href="/pricing" {...ctaTrackAttributes("features-final")}>
						<StartFreeLabel />
					</Link>
				</Button>
			</div>
		</section>
	);
}
