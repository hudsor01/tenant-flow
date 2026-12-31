import type { Metadata } from "next";
import { PrivacyChoicesButton } from "#components/analytics/privacy-choices-button";
import { PageLayout } from "#components/layout/page-layout";
import { CompanyAddress } from "#components/legal/company-address";
import { JsonLdScript } from "#components/seo/json-ld-script";
import { LEGAL_ENTITY_NAME } from "#lib/legal/company";
import { createBreadcrumbJsonLd } from "#lib/seo/breadcrumbs";
import { createPageMetadata } from "#lib/seo/page-metadata";

export const metadata: Metadata = createPageMetadata({
	title: "Privacy Policy | Data Protection & User Rights",
	description:
		"How TenantFlow collects, uses and protects your account data, property and tenant records, and billing details processed by Stripe.",
	path: "/privacy",
});

export default function PrivacyPage() {
	return (
		<PageLayout>
			<JsonLdScript schema={createBreadcrumbJsonLd("/privacy")} />
			<div className="mx-auto min-h-screen max-w-4xl px-6 lg:px-8 section-spacing">
				<h1 className="mb-8 typography-h1">Privacy Policy</h1>
				<p className="mb-6 text-muted-foreground">
					Last Updated: December 31, 2026
				</p>

				<div className="prose prose-gray dark:prose-invert max-w-none">
					<section className="mb-8">
						<h2 id="introduction" className="mb-4 typography-h3 scroll-mt-24">
							1. Introduction
						</h2>
						<p>
							Welcome to TenantFlow, which {LEGAL_ENTITY_NAME} operates
							(&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;). We are
							committed to protecting your privacy and ensuring the security of
							your personal information. This Privacy Policy explains how we
							collect, use, disclose, and safeguard your information when you
							use our property management software platform.
						</p>
						<p>
							By using TenantFlow, you consent to the data practices described
							in this policy. If you do not agree with our policies and
							practices, please do not use our services.
						</p>
					</section>

					<section className="mb-8">
						<h2
							id="information-we-collect"
							className="mb-4 typography-h3 scroll-mt-24"
						>
							2. Information We Collect
						</h2>

						<h3 className="mb-3 typography-h4">2.1 Information You Provide</h3>
						<p>We collect information that you voluntarily provide to us:</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Account Information:</strong> Name, email address, phone
								number, and password when you create an account
							</li>
							<li>
								<strong>Profile Information:</strong> Company name, business
								address, profile photo, and other details you add to your
								profile
							</li>
							<li>
								<strong>Property Data:</strong> Property addresses, unit
								details, rental rates, lease terms, and related property
								management information
							</li>
							<li>
								<strong>Tenant Information:</strong> Tenant names, contact
								information, lease agreements, payment history (as entered by
								you)
							</li>
							<li>
								<strong>Financial Data:</strong> Payment information for your
								TenantFlow subscription billing (processed securely through
								Stripe)
							</li>
							<li>
								<strong>Bank Transactions:</strong> When you import a file from
								your bank, the date, amount and description of each transaction,
								the file&apos;s name and the name you give the account. We do
								not keep the file or connect to your bank, and long account and
								card numbers are cut to their last four digits
							</li>
							<li>
								<strong>Communications:</strong> Messages, support requests, and
								feedback you send to us
							</li>
							<li>
								<strong>Feedback Form:</strong> When you send the feedback form
								in the app, your answers to its three questions and the rating
								you give, if any, saved with your account and emailed to our
								support inbox with your name, email address, plan and sign-up
								date
							</li>
						</ul>

						<h3 className="mb-3 typography-h4">
							2.2 Information Collected Automatically
						</h3>
						<p>
							When you use TenantFlow, we automatically collect certain
							information:
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Usage Data:</strong> Pages viewed and how quickly they
								load, counted by Vercel Web Analytics and Speed Insights, and a
								few actions on the site we record ourselves (Section 8)
							</li>
							<li>
								<strong>Device Information:</strong> Browser type, operating
								system, device type, IP address
							</li>
							<li>
								<strong>Log Data:</strong> Access times, error reports, and
								performance metrics
							</li>
							<li>
								<strong>Advertising Data:</strong> On our public pages, the
								pages you view and whether you create an account, reported to
								Meta to measure our ads, and later whether you start a
								plan&apos;s trial or make a first payment (Section 4.2)
							</li>
							<li>
								<strong>Campaign Data:</strong> When a link with campaign tags
								brings you to our site, those tags, the link&apos;s click ID,
								the page you landed on and the site that linked to you, saved
								with your account if you sign up. In Europe we keep these only
								if you accept (Section 8)
							</li>
							<li>
								<strong>Cookies and Browser Storage:</strong> A sign-in cookie,
								a sidebar cookie, a theme cookie, a region cookie in some
								countries, Meta&apos;s advertising cookies (_fbp and _fbc) on
								our public pages, and the browser storage described in Section 8
							</li>
						</ul>

						<h3 className="mb-3 typography-h4">
							2.3 Third-Party Authentication
						</h3>
						<p>If you choose to sign in using Google OAuth, we collect:</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>Your Google account email address</li>
							<li>
								Your Google profile name and photo (if publicly available)
							</li>
							<li>
								OAuth tokens to authenticate your session (not stored
								permanently)
							</li>
						</ul>
						<p>
							We do not access your Google account data beyond what is necessary
							for authentication and will never read your emails, contacts, or
							other Google services without explicit permission.
						</p>

						<h3
							id="applicants-and-signers"
							className="mb-3 typography-h4 scroll-mt-24"
						>
							2.4 Rental Applicants and Lease Signers
						</h3>
						<p>
							Landlords use TenantFlow to take rental applications and have
							leases signed. If you applied for a rental or signed a lease
							through a link from a landlord, you have no account with us, and
							the landlord decides how your information is used. We store it for
							the landlord.
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Rental Applications:</strong> What you enter in the
								form: your name, email address, phone number and move-in date,
								your current address and landlord, your income, employer and
								other income, pets, vehicles, how many people will live there,
								and the names and phone numbers of your references. We also
								record the IP address and browser type you sent it from, to
								limit abuse. We do not ask for a Social Security number or run a
								credit or background check
							</li>
							<li>
								<strong>Lease Signatures:</strong> The name you type, your
								agreement to sign electronically, the date and time, and your IP
								address and browser type. They are kept with the lease as the
								record of who signed it, and the signed PDF shows them
							</li>
						</ul>
						<p>
							The landlord who sent the link can read what you entered. Section
							6 says how long we keep it. To see, correct or delete it, ask that
							landlord, or email us at{" "}
							<a
								href="mailto:privacy@tenantflow.app"
								className="text-primary-text underline"
							>
								privacy@tenantflow.app
							</a>{" "}
							and we will help.
						</p>
						<p>
							Meta&apos;s pixel does not run on application or signing links.
						</p>
					</section>

					<section className="mb-8">
						<h2
							id="how-we-use-information"
							className="mb-4 typography-h3 scroll-mt-24"
						>
							3. How We Use Your Information
						</h2>
						<p>We use the collected information for the following purposes:</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Service Delivery:</strong> Provide, maintain, and
								improve our property management platform
							</li>
							<li>
								<strong>Account Management:</strong> Create and manage your
								account, authenticate users
							</li>
							<li>
								<strong>Payment Processing:</strong> Process TenantFlow
								subscription payments securely
							</li>
							<li>
								<strong>Communication:</strong> Send important updates, security
								alerts, and respond to support requests
							</li>
							<li>
								<strong>Analytics:</strong> Analyze usage patterns to improve
								user experience and platform performance
							</li>
							<li>
								<strong>Advertising:</strong> Measure whether our ads on
								Meta&apos;s apps, such as Facebook and Instagram, bring visitors
								who create an account and go on to pay (Section 4.2)
							</li>
							<li>
								<strong>Security:</strong> Detect, prevent, and address fraud,
								security issues, and technical problems
							</li>
							<li>
								<strong>Legal Compliance:</strong> Comply with legal obligations
								and enforce our Terms of Service
							</li>
						</ul>
					</section>

					<section className="mb-8">
						<h2 id="sharing" className="mb-4 typography-h3 scroll-mt-24">
							4. How We Share Your Information
						</h2>
						<p>
							We do not sell your personal information for money. We do share
							some of it with Meta to measure our ads (Section 4.2). California
							law calls that &quot;sharing&quot; for cross-context behavioral
							advertising, and you can opt out of it (Section 8). We may also
							share your information in the following circumstances:
						</p>

						<h3 className="mb-3 typography-h4">4.1 Service Providers</h3>
						<p>We share data with these third-party service providers:</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Supabase:</strong> Database hosting, authentication and
								file storage
							</li>
							<li>
								<strong>Stripe:</strong> Subscription payments and sales tax
								calculation. Stripe collects your card details directly; we
								never receive them
							</li>
							<li>
								<strong>Vercel:</strong> Website hosting, plus Web Analytics and
								Speed Insights, which count page views and measure load times
								without cookies
							</li>
							<li>
								<strong>Resend:</strong> Email delivery
							</li>
							<li>
								<strong>Sentry:</strong> Error monitoring. When something
								breaks, Sentry receives an error report with your browser and
								device type, the page address with any query string removed,
								and, when you are signed in, your account ID
							</li>
							<li>
								<strong>Google:</strong> Sign-in, only if you choose Sign in
								with Google (see Section 2.3)
							</li>
						</ul>
						<p>
							These providers are contractually obligated to protect your data
							and use it only for the services they provide to us. We also run
							n8n, workflow automation software, on our own server: it receives
							error notifications so we can respond to them.
						</p>

						<h3 className="mb-3 typography-h4">4.2 Advertising Measurement</h3>
						<p>
							<strong>Meta:</strong> Meta Platforms, which runs Facebook and
							Instagram, measures our ads. On our public pages, Meta&apos;s
							pixel sends Meta the address of each page you view and of the page
							that linked you to it, your IP address, your browser type and
							screen size, and Meta&apos;s cookies (Section 8). It does not run
							in the app (your dashboard and every page behind sign-in), on the
							sign-in pages (including password reset and email confirmation),
							on lease signing and rental application links, or on search
							results. When you create an account with our sign-up form, our
							server reports the new account to Meta, and so does your browser,
							except on the sign-in pages. Your new account records whether the
							browser you created it in allowed this sharing at that moment, and
							our server reports the sign-up only if it did. When you create an
							account by signing in with Google, your browser reports nothing:
							our server alone reports the new account to Meta, the first time
							you open the app during the first hour after you create it, and
							only if the browser you open it in allows this sharing then. Our
							server&apos;s report also carries your email address and account
							ID, each hashed: turned into a fixed code that does not show them,
							but that Meta can compare with the codes of the email addresses it
							already holds, to match the sign-up to a Meta account. It also
							carries your IP address, your browser type and Meta&apos;s
							cookies. Meta uses this information under its own terms and
							privacy policy.
						</p>
						<p>
							Our server also tells Meta when you choose a plan that starts with
							a trial, and when you make your first payment, with the amount
							before tax. It does this only for an account created with our
							sign-up form in a browser that allowed this sharing, and stops
							once you open the app in a browser that does not allow it. These
							two reports carry your hashed email address and the time, and
							nothing about your card, your properties or your tenants.
						</p>
						<p>
							Global Privacy Control and Your Privacy Choices turn this off
							(Sections 7.5 and 8).
						</p>
						<p>
							If you visit from the European Economic Area, the United Kingdom
							or Switzerland, we ask first: Meta&apos;s pixel does not load, and
							nothing in this section is sent to Meta, unless you accept. We go
							by the country of your IP address and your device&apos;s time
							zone. You can change your answer at any time with Your Privacy
							Choices.
						</p>

						<h3 className="mb-3 typography-h4">4.3 Legal Requirements</h3>
						<p>We may disclose your information if required by law or to:</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>Comply with legal processes or government requests</li>
							<li>Enforce our Terms of Service</li>
							<li>
								Protect the rights, property, or safety of TenantFlow, our
								users, or the public
							</li>
						</ul>

						<h3 className="mb-3 typography-h4">4.4 Business Transfers</h3>
						<p>
							If TenantFlow is involved in a merger, acquisition, or sale of
							assets, your information may be transferred. We will notify you of
							any such change and provide choices regarding your information.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="security" className="mb-4 typography-h3 scroll-mt-24">
							5. Data Security
						</h2>
						<p>
							We implement industry-standard security measures to protect your
							data:
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Encryption:</strong> All data is encrypted in transit
								(HTTPS/TLS) and at rest (AES-256)
							</li>
							<li>
								<strong>Access Controls:</strong> row-level access control and
								multi-factor authentication options
							</li>
							<li>
								<strong>Secure Infrastructure:</strong> Hosted on SOC 2
								compliant platforms (Supabase, Vercel)
							</li>
							<li>
								<strong>Regular Audits:</strong> Security monitoring and
								vulnerability scanning
							</li>
							<li>
								<strong>Data Backups:</strong> Regular automated backups with
								disaster recovery procedures
							</li>
						</ul>
						<p>
							While we strive to protect your information, no method of
							transmission over the Internet is 100% secure. You are responsible
							for maintaining the confidentiality of your account credentials.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="retention" className="mb-4 typography-h3 scroll-mt-24">
							6. Data Retention
						</h2>
						<p>
							We retain your personal information for as long as necessary to
							provide our services and comply with legal obligations:
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Active Accounts:</strong> Data is retained while your
								account is active
							</li>
							<li>
								<strong>Deleted Accounts:</strong> Account deletion runs 30 days
								after you request it, and waits while any of your leases is
								active. It deletes your sign-in account, name, email, phone,
								profile photo and emergency contact, marks your properties
								inactive, stops your recurring expenses, and deletes your
								activity history, notifications, notification preferences and
								settings, rental applications, imported bank transactions with
								their file and account names, property key dates, and your
								communication history with tenants. Your property photos are
								deleted 30 days after your properties are marked inactive. Your
								leases, tenants, units, maintenance requests, inspections,
								turnovers, vendors, documents and their files, expenses,
								security deposit records, late notices and rent records are kept
								for 7 years after that, for tax and legal claims, and then
								deleted
							</li>
							<li>
								<strong>Deleted Properties:</strong> The photos of a property
								you delete are deleted 30 days later. Its other records are kept
								while your account exists
							</li>
							<li>
								<strong>Financial Records:</strong> Your expenses, security
								deposit records and rent records are kept while your account
								exists, and for 7 years after account deletion
							</li>
							<li>
								<strong>Bank Transactions:</strong> Kept until you remove the
								file they came from, or until account deletion deletes them
							</li>
							<li>
								<strong>Subscription Payments:</strong> The amount, sales tax
								and date of each TenantFlow payment you make are kept with your
								account, and for 7 years after account deletion
							</li>
							<li>
								<strong>Notifications:</strong> Moved out of the app 90 days
								after you read them, or 180 days after they arrive if unread
							</li>
							<li>
								<strong>Error Reports and Email Delivery Records:</strong> Moved
								out of the app after 90 days
							</li>
							<li>
								<strong>Recorded Actions:</strong> Deleted after 180 days, and
								unlinked from your account when it is deleted
							</li>
							<li>
								<strong>Sign-up Campaign Record:</strong> The campaign record
								saved with your new account (Section 8) is kept while your
								account exists, and account deletion deletes it
							</li>
							<li>
								<strong>Accepted Terms:</strong> The versions of our Terms and
								this policy you accepted at sign-up, and the date, are kept
								while your account exists, and for 7 years after account
								deletion
							</li>
							<li>
								<strong>Feedback Form Answers:</strong> The answers and rating
								you send from the feedback form in the app are kept while your
								account exists, and account deletion deletes them. The copy
								emailed to our support inbox when you sent them is not deleted
								with your account
							</li>
							<li>
								<strong>Security Logs:</strong> Moved out of the app after 30
								days to 1 year, depending on severity
							</li>
							<li>
								<strong>Rental Applications:</strong> Applications that never
								became a tenant record are anonymized 730 days after they are
								submitted, or after the landlord decides on them
							</li>
							<li>
								<strong>Lease Signatures:</strong> The name, time, IP address
								and browser type of each signature are kept with the lease, and
								for 7 years after account deletion
							</li>
							<li>
								<strong>Backup Data:</strong> Backups are retained for disaster
								recovery purposes
							</li>
						</ul>
						<p>
							Records moved out of the app are kept in archives that only our
							systems can read.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="your-rights" className="mb-4 typography-h3 scroll-mt-24">
							7. Your Rights and Choices
						</h2>
						<p>
							You have the following rights regarding your personal information:
						</p>

						<h3 className="mb-3 typography-h4">7.1 Access and Portability</h3>
						<p>
							You can download your profile, properties, units, tenants, leases,
							maintenance requests, expenses, recurring expenses, property key
							dates, communication history with tenants and document list as a
							JSON file from your account settings at any time, including after
							your subscription or trial ends. You can also request your data by
							contacting us at{" "}
							<a
								href="mailto:privacy@tenantflow.app"
								className="text-primary-text underline"
							>
								privacy@tenantflow.app
							</a>
						</p>

						<h3 className="mb-3 typography-h4">7.2 Correction and Updates</h3>
						<p>
							You can update your account information, property data and tenant
							records in the app while you have a trial, an active subscription
							or the Free plan. If you have none of these, Settings stays open,
							and there you can still change your email address, phone number
							and emergency contact.
						</p>

						<h3 className="mb-3 typography-h4">7.3 Deletion</h3>
						<p>
							You can request deletion of your account from your account
							settings at any time, including after your subscription or trial
							ends, or by contacting us at{" "}
							<a
								href="mailto:privacy@tenantflow.app"
								className="text-primary-text underline"
							>
								privacy@tenantflow.app
							</a>
							. Deletion runs 30 days after the request, and you can cancel it
							until then; Section 6 describes what it removes and what it keeps.
							Some information may be retained as required by law or for
							legitimate business purposes.
						</p>

						<h3 className="mb-3 typography-h4">7.4 Marketing Communications</h3>
						<p>
							You can opt out of marketing emails by clicking
							&quot;unsubscribe&quot; in any marketing email or updating your
							communication preferences in account settings.
						</p>

						<h3 className="mb-3 typography-h4">
							7.5 Do Not Track and Global Privacy Control
						</h3>
						<p>
							Some browsers support a &quot;Do Not Track&quot; feature.
							TenantFlow does not currently respond to Do Not Track signals. We
							do honor Global Privacy Control: when your browser sends it, our
							public pages do not load Meta&apos;s pixel, and we report nothing
							about your visit or your sign-up to Meta. If your account allowed
							the sharing before, opening the app in that browser also turns it
							off for the account&apos;s trial and payment reports. We treat it
							as your request to opt out of the sharing described in Section
							4.2.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="cookies" className="mb-4 typography-h3 scroll-mt-24">
							8. Cookies and Tracking Technologies
						</h2>
						<p>We use these cookies of our own:</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>Sign-in Cookie:</strong> Keeps you signed in. The
								platform does not work without it
							</li>
							<li>
								<strong>Sidebar Cookie:</strong> Remembers whether you left the
								dashboard sidebar open or closed
							</li>
							<li>
								<strong>Theme Cookie (tenantflow_theme_mode):</strong> Remembers
								whether you chose the light, dark or system look, for one year
							</li>
							<li>
								<strong>Region Cookie (tf-ad-region):</strong> Set only when you
								visit from the European Economic Area, the United Kingdom or
								Switzerland, so we ask before Meta&apos;s pixel loads or your
								browser keeps a campaign record or visit ID. It is deleted when
								you close your browser
							</li>
						</ul>
						<p>
							On our public pages, Meta&apos;s pixel sets two advertising
							cookies (Section 4.2), in Europe only if you accept:
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								<strong>_fbp:</strong> Identifies your browser to Meta with a
								random number, so Meta can recognize your later visits
							</li>
							<li>
								<strong>_fbc:</strong> Set when you arrive from a link on
								Facebook or Instagram, such as one of our ads. It holds the ID
								Meta added to that link, so Meta can tell which ad or post
								brought you
							</li>
						</ul>
						<p>
							Our analytics, Vercel Web Analytics and Speed Insights, do not use
							cookies. We also record a few actions in our own database: each
							visit that arrives by a link with campaign tags or Meta&apos;s
							click ID, how that visit went on the page the link opened (how
							many seconds you stayed, how far down you scrolled and which page
							you opened next), the steps toward signing up (clicking
							&quot;Start free&quot;, opening and completing sign-up, starting
							and completing checkout), how far you get in the sign-up form
							(that you started your email or password, sent the form or left
							it, which part or password rule was still missing, and the code of
							any error, but never what you type), which questions, comparisons
							and guides you open or print, clicks on our contact links, and
							whether a contact or newsletter form was sent, with the subject
							and how you heard about us. Each record holds the page, the site
							you came from, the five campaign tags (utm_source, utm_medium,
							utm_campaign, utm_term and utm_content) of the most recent tagged
							link that brought you in the last 90 days (see Campaign Record
							below), and a random ID for your visit that your browser keeps in
							session storage until you close the tab; when you are signed in,
							it is linked to your account. In the European Economic Area, the
							United Kingdom and Switzerland, the campaign tags and the visit ID
							are left out, and nothing is recorded about the visit a tagged
							link opened, unless you accept ad measurement. These records hold
							no IP address or cookie (your IP address is used only briefly, to
							limit abuse) and are deleted after 180 days. We also keep some
							data in your browser&apos;s own storage: your display preferences,
							unsent form drafts, which prompts you have dismissed, a copy of
							your recently viewed data so pages load faster, the email address
							you sign up with, until you close the tab, so the next page can
							send your confirmation email again, your choice under Your Privacy
							Choices, and, once you create an account, that account&apos;s ID,
							so its sign-up is reported to Meta, and its campaign record saved,
							only once. It stays on your device, except that an account created
							with our sign-up form records whether this browser allowed the
							sharing with Meta at that moment, an account created with Google
							has its sign-up reported only when this browser tells our server
							that it allows that sharing (Section 4.2), and the campaign record
							described next.
						</p>
						<p>
							<strong>Campaign Record:</strong> When a link with campaign tags
							brings you to our site, such as one of our ads or emails, your
							browser keeps a record of it in its local storage for 90 days (in
							the European Economic Area, the United Kingdom and Switzerland,
							only if you accept ad measurement): the link&apos;s campaign tags
							(utm_source, utm_medium, utm_campaign, utm_term and utm_content),
							the click ID Meta adds to links from Facebook and Instagram
							(fbclid), the page you landed on, the site that linked to you, and
							the date and time. It keeps the first such link and the most
							recent one, and records nothing on lease signing and rental
							application links. While the record is kept, the recorded actions
							described above carry the five tags of the most recent link, but
							not its click ID, on later visits too, even ones that did not come
							from a tagged link. The rest of the record stays in your browser
							unless you create an account: the full record is then saved with
							your new account, by the sign-up form itself, or, when you create
							the account by signing in with Google, the first time you open the
							app during the first hour after you create it. We use it to see
							which campaigns bring visits, recorded actions, sign-ups and paid
							subscriptions. Your Privacy Choices and Global Privacy Control
							turn off the sharing with Meta. In Europe they also delete this
							record and the visit ID; elsewhere they do not change them.
							Account deletion deletes the record saved with your account
							(Section 6). Clearing this site&apos;s data in your browser
							removes the browser&apos;s copy.
						</p>
						<p>
							<strong>Your Privacy Choices:</strong> To opt out of the sharing
							with Meta described in Section 4.2, use{" "}
							<PrivacyChoicesButton className="font-medium text-primary-text underline underline-offset-[0.125em]" />
							, also at the foot of our marketing pages. Turning it off there
							also deletes the _fbp and _fbc cookies. Your choice is kept in
							this browser, through sign-out, until you clear its site data, so
							make it again in each browser you use. The next time you open the
							app there, the choice is also saved to your account, so our server
							stops reporting your trial and payment. A Global Privacy Control
							signal turns it off for you (Section 7.5), but does not delete
							Meta&apos;s cookies set before then; you can delete them in your
							browser settings.
						</p>
						<p>
							You can block or delete cookies and browser storage in your
							browser settings. Blocking the sign-in cookie signs you out.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="children" className="mb-4 typography-h3 scroll-mt-24">
							9. Children&apos;s Privacy
						</h2>
						<p>
							TenantFlow is not intended for use by individuals under the age of
							18. We do not knowingly collect personal information from
							children. If we become aware that we have collected information
							from a child, we will delete it promptly.
						</p>
					</section>

					<section className="mb-8">
						<h2
							id="international-users"
							className="mb-4 typography-h3 scroll-mt-24"
						>
							10. International Users
						</h2>
						<p>
							TenantFlow is operated in the United States. If you are accessing
							our services from outside the U.S., your information will be
							transferred to and processed in the United States, which may have
							different data protection laws than your country.
						</p>
						<p>
							If you are in the European Economic Area (EEA), you can download
							your data and request deletion of your account as Section 7
							describes. For any other request about your personal information,
							contact us at{" "}
							<a
								href="mailto:privacy@tenantflow.app"
								className="text-primary-text underline"
							>
								privacy@tenantflow.app
							</a>
							.
						</p>
					</section>

					<section className="mb-8">
						<h2
							id="third-party-links"
							className="mb-4 typography-h3 scroll-mt-24"
						>
							11. Third-Party Links
						</h2>
						<p>
							Our platform may contain links to third-party websites or
							services. We are not responsible for the privacy practices of
							these external sites. We encourage you to review their privacy
							policies before providing any personal information.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="changes" className="mb-4 typography-h3 scroll-mt-24">
							12. Changes to This Privacy Policy
						</h2>
						<p>
							We may update this Privacy Policy from time to time to reflect
							changes in our practices or for legal, operational, or regulatory
							reasons. We will notify you of significant changes by:
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>Posting the updated policy on this page</li>
							<li>Updating the &quot;Last Updated&quot; date at the top</li>
							<li>Sending an email notification for material changes</li>
						</ul>
						<p>
							Your continued use of TenantFlow after changes become effective
							constitutes acceptance of the updated policy.
						</p>
					</section>

					<section className="mb-8">
						<h2 id="contact" className="mb-4 typography-h3 scroll-mt-24">
							13. Contact Us
						</h2>
						<p>
							If you have questions, concerns, or requests regarding this
							Privacy Policy or our data practices, please contact us:
						</p>
						<div className="mt-4 rounded-lg bg-muted p-6">
							<p className="mt-0 mb-2">
								<strong>Email:</strong>{" "}
								<a
									href="mailto:privacy@tenantflow.app"
									className="text-primary-text underline"
								>
									privacy@tenantflow.app
								</a>
							</p>
							<p className="mt-0 mb-2">
								<strong>Support:</strong>{" "}
								<a
									href="mailto:support@tenantflow.app"
									className="text-primary-text underline"
								>
									support@tenantflow.app
								</a>
							</p>
							<CompanyAddress />
							<p className="mt-0 mb-0">
								<strong>Response Time:</strong> We aim to respond to all privacy
								requests within 30 days
							</p>
						</div>
					</section>

					<section className="mb-8">
						<h2 id="ccpa" className="mb-4 typography-h3 scroll-mt-24">
							14. California Privacy Rights (CCPA)
						</h2>
						<p>
							If you are a California resident, you have additional rights under
							the California Consumer Privacy Act (CCPA):
						</p>
						<ul className="mt-5 mb-4 ml-6 pl-6.5 list-disc [&>li]:my-2">
							<li>
								Right to know what personal information we collect and how
								it&apos;s used
							</li>
							<li>Right to request deletion of your personal information</li>
							<li>
								Right to opt out of the sale or sharing of personal information:
								we do not sell it for money, and you can opt out of the sharing
								with Meta described in Section 4.2 with Your Privacy Choices or
								a Global Privacy Control signal (Section 8)
							</li>
							<li>
								Right to non-discrimination for exercising your privacy rights
							</li>
						</ul>
						<p>
							To exercise these rights, email{" "}
							<a
								href="mailto:privacy@tenantflow.app"
								className="text-primary-text underline"
							>
								privacy@tenantflow.app
							</a>
						</p>
					</section>

					<div className="mt-12 border-t pt-8 text-muted-foreground">
						<p className="mt-0 mb-0">
							This Privacy Policy is effective as of October 5, 2025 and applies
							to all users of the TenantFlow platform.
						</p>
						<p className="mt-4 mb-0">
							<strong>TenantFlow</strong> is a property management software
							platform designed to help landlords efficiently manage properties,
							tenants, leases, and financial operations.
						</p>
					</div>
				</div>
			</div>
		</PageLayout>
	);
}
