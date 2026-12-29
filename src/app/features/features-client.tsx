import { AllFeaturesSection } from "#components/landing/all-features-section";
import { FeatureDetailsSection } from "#components/landing/feature-details-section";
import { FinalCtaSection } from "#components/landing/final-cta-section";
import { HeroSection } from "#components/landing/hero-section";
import { PageLayout } from "#components/layout/page-layout";
import { LogoCloud } from "#components/sections/logo-cloud";

export default function FeaturesClient() {
	return (
		<PageLayout>
			<HeroSection />
			<FeatureDetailsSection />
			<AllFeaturesSection />
			<LogoCloud />
			<FinalCtaSection />
		</PageLayout>
	);
}
