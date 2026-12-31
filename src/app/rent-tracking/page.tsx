import type { Metadata } from "next";
import Link from "next/link";
import { BrandWordmark } from "#components/brand/brand-wordmark";
import { FeatureRecording } from "#components/landing/feature-recording";
import { PageLayout } from "#components/layout/page-layout";
import { SignedInSwitch } from "#components/marketing/signed-in-switch";
import { StickyConversionCta } from "#components/marketing/sticky-conversion-cta";
import {
	TrialSignupButton,
	TrialSignupProvider,
} from "#components/pricing/trial-signup";
import { SampleRoll } from "#components/rent-landing/sample-roll";
import { getPricingPlan, type PlanId } from "#config/pricing";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatCount } from "#lib/formatters/count";
import { createPageMetadata } from "#lib/seo/page-metadata";
import { formatPrice } from "#lib/utils/currency";

/**
 * The landing page for the "Rent roll and late rent" ad: the ad's headline and
 * picture first, then what happens when rent is late, setup and prices, with
 * the sign-up form opening here. No site menu, so the page has one thing to
 * do. Kept out of search: /features and /pricing answer those queries.
 */
export const metadata: Metadata = createPageMetadata({
	title: "Rent Roll: See Who Paid and Who's Late",
	description:
		"A rent roll for every unit, every month, and an alert when rent is late. Try TenantFlow free for 14 days with your own rentals. No credit card.",
	path: "/rent-tracking",
	ogCard: "site",
	noindex: true,
});

const LINK_CLASS =
	"text-primary-text underline decoration-current underline-offset-4 hover:no-underline";

const H2_CLASS =
	"text-balance text-3xl font-bold tracking-tight text-foreground lg:text-4xl";

/** On the blue band, as the /faq and /help bands draw their buttons. */
const BAND_BUTTON_CLASS =
	"w-full bg-primary-foreground text-primary-text hover:bg-primary-foreground/90 dark:hover:bg-primary-foreground/90 focus-visible:ring-primary-foreground/80 sm:w-auto";

const WHEN_LATE = [
	{
		title: "You get an alert",
		text: "Each lease has its own grace period. The day rent passes it, an alert shows in the app. Growth and Max email you too.",
	},
	{
		title: "You send a notice",
		text: "Create a late rent notice from what the tenant owes and download it as a PDF. Growth and Max can email it for you.",
	},
	{
		title: "You log the payment",
		text: "Record the date and how it was paid: cash, check, Zelle. Mark several leases paid at once when the first of the month gets busy.",
	},
];

const SETUP = [
	{
		title: "Add a property and its units",
		text: "Type them in, or import the spreadsheet you already keep, tenants and leases included.",
	},
	{
		title: "Add the tenant and lease",
		text: "Enter the rent, the day it's due and the grace period.",
	},
	{
		title: "Start tracking rent",
		text: "A charge posts every month from then on, and the rent roll fills itself in.",
	},
];

const QUESTIONS = [
	{
		question: "Does rent go through TenantFlow?",
		answer:
			"No. Your tenants keep paying you the way they do now, and you record what arrives. You can also import a bank statement and match deposits to tenants.",
	},
	{
		question: "Do my tenants need an account?",
		answer:
			"No. Tenants are records only you see. They never get a login or an app to install.",
	},
	{
		question: "What happens after 14 days?",
		answer:
			"Up to 3 properties and 3 units stay free, with no card. A bigger account picks a plan to keep going, and that's when we ask for a card.",
	},
];

function planRow(id: PlanId) {
	const plan = getPricingPlan(id);
	if (!plan) throw new DiagnosticError(`rent landing page: no "${id}" plan`);
	const { properties, units } = plan.limits;
	return {
		id,
		name: plan.name,
		monthly:
			plan.price.monthly === 0
				? "$0"
				: formatPrice(plan.price.monthly, { interval: "month" }),
		annual: formatPrice(plan.price.annual, { interval: "year" }),
		limits:
			properties === -1
				? "Unlimited properties and units"
				: `Up to ${formatCount(properties, "property", "properties")} and ${formatCount(units, "unit")}`,
	};
}

const TRIAL = planRow("trial");
const PLANS = [
	planRow("free"),
	planRow("starter"),
	planRow("growth"),
	planRow("max"),
];

export default function RentTrackingPage() {
	return (
		<TrialSignupProvider>
			<header className="border-b border-border bg-background">
				<div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6 lg:px-8">
					<Link href="/" className="flex min-h-11 items-center">
						<BrandWordmark className="h-7" />
					</Link>
					<SignedInSwitch
						signedOut={
							<Link
								href="/login"
								className="flex min-h-11 items-center font-medium text-foreground hover:text-primary-text"
							>
								Sign In
							</Link>
						}
						signedIn={
							<Link
								href="/dashboard"
								className="flex min-h-11 items-center font-medium text-foreground hover:text-primary-text"
							>
								Dashboard
							</Link>
						}
					/>
				</div>
			</header>
			<PageLayout showNavbar={false} showGridPattern={false}>
				<section className="bg-primary text-primary-foreground">
					<div className="mx-auto grid max-w-7xl items-center gap-8 px-6 py-10 lg:grid-cols-2 lg:gap-16 lg:px-8 lg:py-24">
						<div>
							<h1 className="mb-4 text-balance text-4xl font-bold leading-tight tracking-tight text-primary-foreground sm:text-5xl lg:mb-6 lg:text-6xl">
								See who paid and who&apos;s late.
							</h1>
							<p className="mb-6 max-w-lg text-lg leading-relaxed text-primary-foreground lg:mb-8 lg:text-xl">
								A rent roll for every unit, every month, and an alert when rent
								is late.
							</p>
							<TrialSignupButton
								location="rent-landing-hero"
								label="Start free trial"
								size="lg"
								className={BAND_BUTTON_CLASS}
							/>
							<p className="mt-3 mb-0 text-sm text-primary-foreground">
								14 days, no credit card. {TRIAL.limits}. After that, up to 3
								properties and 3 units stay free.
							</p>
						</div>
						<SampleRoll />
					</div>
				</section>

				<section className="py-16 lg:py-24">
					<div className="mx-auto max-w-7xl px-6 lg:px-8">
						<h2 className={`${H2_CLASS} mb-8 lg:mb-12`}>When rent is late</h2>
						<div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
							<dl className="m-0 grid gap-8 lg:col-span-5">
								{WHEN_LATE.map((step) => (
									<div key={step.title}>
										<dt className="mb-2 text-xl font-bold text-foreground">
											{step.title}
										</dt>
										<dd className="m-0 leading-relaxed text-muted-foreground">
											{step.text}
										</dd>
									</div>
								))}
							</dl>
							<FeatureRecording
								name="rent-roll"
								label="The real app with sample data: two late leases are marked paid by Zelle, and the total owed drops from $3,100 to $0."
								className="mx-auto max-w-md sm:max-w-none lg:col-span-7"
							/>
						</div>
					</div>
				</section>

				<section className="bg-muted/40 py-16 lg:py-24">
					<div className="mx-auto max-w-7xl px-6 lg:px-8">
						<h2 className={`${H2_CLASS} mb-8 lg:mb-12`}>
							Set up your first rental
						</h2>
						<ol className="m-0 grid list-none gap-8 pl-0 md:grid-cols-3 md:gap-12 [&>li]:mb-0">
							{SETUP.map((step, index) => (
								<li key={step.title}>
									<h3 className="mb-2 text-xl font-bold text-foreground">
										{index + 1}. {step.title}
									</h3>
									<p className="mb-0 leading-relaxed text-muted-foreground">
										{step.text}
									</p>
								</li>
							))}
						</ol>
					</div>
				</section>

				<section id="plans" className="scroll-mt-6 py-16 lg:py-24">
					<div className="mx-auto max-w-7xl px-6 lg:px-8">
						<h2 className={`${H2_CLASS} mb-3`}>
							What it costs after the trial
						</h2>
						<p className="mb-8 max-w-2xl text-lg leading-relaxed text-muted-foreground">
							Every plan, the free one too, has the rent roll, late rent alerts
							in the app, bank statement import, security deposits, leases,
							repairs and expenses.
						</p>
						<ul className="m-0 mb-8 list-none divide-y divide-border border-y border-border pl-0 [&>li]:mb-0">
							{PLANS.map((plan) => (
								<li
									key={plan.id}
									className="grid gap-x-8 gap-y-1 py-5 sm:grid-cols-12 sm:items-baseline"
								>
									<h3 className="mb-0 text-xl font-bold text-foreground sm:col-span-2">
										{plan.name}
									</h3>
									<p className="mb-0 text-foreground sm:col-span-5">
										<span className="text-2xl font-bold tabular-nums">
											{plan.monthly}
										</span>{" "}
										{plan.id !== "free" && (
											<span className="text-muted-foreground">
												or {plan.annual}
											</span>
										)}
									</p>
									<p className="mb-0 text-muted-foreground sm:col-span-5">
										{plan.limits}
									</p>
								</li>
							))}
						</ul>
						<div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
							<SignedInSwitch
								signedOut={
									<TrialSignupButton
										location="rent-landing-plans"
										label="Start free trial"
										size="lg"
										className="w-full sm:w-auto"
									/>
								}
								signedIn={null}
							/>
							<Link href="/pricing" className={LINK_CLASS}>
								Compare the plans
							</Link>
						</div>
					</div>
				</section>

				<section className="bg-muted/40 py-16 lg:py-24">
					<div className="mx-auto max-w-7xl px-6 lg:px-8">
						<h2 className={`${H2_CLASS} mb-8 lg:mb-12`}>Before you start</h2>
						<div className="grid gap-8 md:grid-cols-3 md:gap-12">
							{QUESTIONS.map(({ question, answer }) => (
								<div key={question}>
									<h3 className="mb-2 text-xl font-bold text-foreground">
										{question}
									</h3>
									<p className="mb-0 leading-relaxed text-muted-foreground">
										{answer}
									</p>
								</div>
							))}
						</div>
					</div>
				</section>
			</PageLayout>
			<StickyConversionCta
				primaryAction={
					<TrialSignupButton
						location="sticky-bar"
						label="Start free trial"
						size="sm"
					/>
				}
			/>
		</TrialSignupProvider>
	);
}
