import Link from "next/link";
import { Button } from "#components/ui/button";
import {
	contactTrackAttributes,
	ctaTrackAttributes,
} from "#lib/analytics/cta-attributes";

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
				<div className="flex shrink-0 flex-col gap-3 sm:flex-row">
					<Button size="lg" asChild>
						<Link href="/pricing" {...ctaTrackAttributes("features-final")}>
							Start free — no card
						</Link>
					</Button>
					<Button size="lg" variant="outline" asChild>
						<Link
							href="/contact?topic=demo"
							{...contactTrackAttributes("features-final-demo")}
						>
							Request a demo
						</Link>
					</Button>
				</div>
			</div>
		</section>
	);
}
