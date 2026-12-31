import { AllFeaturesSection } from "#components/landing/all-features-section";
import { FeatureDetailsSection } from "#components/landing/feature-details-section";
import { FinalCtaSection } from "#components/landing/final-cta-section";
import { HeroSection } from "#components/landing/hero-section";
import { PageLayout } from "#components/layout/page-layout";
import { StickyConversionCta } from "#components/marketing/sticky-conversion-cta";
import { TrialSignupProvider } from "#components/pricing/trial-signup";
import { LogoCloud } from "#components/sections/logo-cloud";

export default function FeaturesClient() {
	return (
		<TrialSignupProvider>
			<PageLayout>
				<HeroSection />
				<FeatureDetailsSection />
				<AllFeaturesSection />
				<LogoCloud />
				<FinalCtaSection />
			</PageLayout>
			<StickyConversionCta />
		</TrialSignupProvider>
	);
}
