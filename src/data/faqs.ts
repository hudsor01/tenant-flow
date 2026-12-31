/**
 * Static FAQ data, by category. Each question's anchor on /faq is
 * `faqAnchor(question)` (`#components/faq-accordion`).
 */

export interface FAQQuestion {
	question: string;
	answer: string;
}

export interface FAQCategory {
	category: string;
	questions: FAQQuestion[];
}

export const faqData: FAQCategory[] = [
	{
		category: "Getting Started",
		questions: [
			{
				question: "How do I get started with TenantFlow?",
				answer:
					"Sign up for the 14-day free trial — no credit card required. Import your properties, tenants and leases from a spreadsheet, or add them one at a time, and upload your existing documents to the vault. There's no long onboarding process; you can start the same day.",
			},
			{
				question: "Can I import my existing property data?",
				answer:
					"Yes. One Excel or CSV file brings in your properties, units, tenants and leases. Existing documents (PDFs, images) upload directly into the document vault under the right entity (property, lease, tenant, maintenance, inspection, or expense). Reach out to support if your portfolio is non-trivial and you want help validating the import.",
			},
			{
				question: "What does TenantFlow help me do that a spreadsheet doesn't?",
				answer:
					"A spreadsheet can't store and search your lease PDFs, send leases for e-signature, export financial statements and year-end reports, or keep maintenance history and vendor costs attached to each unit. TenantFlow does all of that in one place.",
			},
			{
				question: "What changes once I switch?",
				answer:
					"You replace a tangle of spreadsheets, email threads, and file folders with one record per property, lease, and tenant. Lease PDFs, receipts, and inspection reports sit in the document vault, and its date-filtered zip download gives your CPA one folder at tax time.",
			},
		],
	},
	{
		category: "Features & Benefits",
		questions: [
			{
				question: "Do my tenants create accounts or log in?",
				answer:
					"No. TenantFlow is built for the landlord — tenants are records you keep for your own tracking, not platform users. You never have to manage tenant logins, password resets, or account support.",
			},
			{
				question: "What does TenantFlow actually help me do?",
				answer:
					"Track properties and units, keep tenant and lease records, follow rent in a ledger and a monthly rent roll, match your bank statement to rent and expenses, record security deposits, take rental applications online, log maintenance and vendor costs, work through a unit turnover, keep track of dates such as insurance and license renewals, put a year's rent and expenses on the lines of Schedule E, e-sign leases, and keep every document in one searchable vault. The features page lists everything and which plan includes it.",
			},
			{
				question: "What replaces my spreadsheets and email threads?",
				answer:
					"One record for each property, unit, tenant and lease, with its documents attached. Maintenance requests keep their vendor and cost history, a tenant's page keeps your log of calls, texts and visits, and leases go out for e-signature instead of print-and-scan.",
			},
			{
				// Q9 (2026-11-24 SEO audit): the objections the compare pages
				// raise, answered from llms-full-facts.ts.
				question: "Do tenants pay you through TenantFlow?",
				answer:
					"No, by design. TenantFlow doesn't process payments: tenants pay you the way they do today, and you log each payment you receive in the lease's rent ledger, where every charge and receipt stays on record.",
			},
			{
				question: "Does TenantFlow connect to my bank?",
				answer:
					"No. You download a CSV file from your bank and choose it on the Bank Import page, on any plan. TenantFlow suggests which deposits were rent, remembers who pays for each lease, and lets you record withdrawals as expenses. Nothing is recorded until you confirm it, and the file itself isn't kept.",
			},
			{
				question: "Can I track security deposits?",
				answer:
					"Yes, on every plan. Record the deposit on its lease, add deductions, and record what you returned. The lease shows your state's return deadline with its statute, and you can create an itemized PDF letter to send. Neither is legal advice.",
			},
			{
				question: "Does TenantFlow run credit or background checks?",
				answer:
					"No. TenantFlow runs no credit, background or eviction checks. Applicants apply through a shareable link for a unit, without an account; you review each application, set its status and keep private notes on it, and use a screening service of your choice for checks.",
			},
			{
				question: "Is TenantFlow suitable for my portfolio size?",
				answer:
					"Yes. The Free plan covers up to 3 properties and 3 units, Starter handles up to 10 properties / 25 units, Growth manages up to 20 properties / 100 units, and Max supports unlimited properties and units.",
			},
		],
	},
	{
		category: "Implementation & Support",
		questions: [
			{
				question: "How long does setup take?",
				answer:
					"It depends on how many rentals you have and what your records look like. One Excel or CSV file brings in your properties, units, tenants and leases, and the document vault takes your existing PDFs and images. You can start with one property and add the rest later.",
			},
			{
				question: "What kind of support do you provide?",
				answer:
					"Email support is included on every plan, with priority support on Growth and Max. We are not a 24/7 operation — expect responses during US business hours.",
			},
			{
				question: "Can I use TenantFlow on my phone?",
				answer:
					"Yes, in your phone's browser. TenantFlow is a web app that works at phone widths, so there's nothing to install; there is no native app.",
			},
			{
				question: "Do you integrate with my existing systems?",
				answer:
					"Not directly yet: TenantFlow has no built-in integrations with accounting or listing tools. Every plan exports the income statement, cash flow, balance sheet, year-end report and Schedule E report as CSV, which you can open in a spreadsheet or hand to your accountant; Growth and Max add the year-end and tax-document PDFs.",
			},
		],
	},
	{
		category: "Security & Compliance",
		questions: [
			{
				question: "How secure is my data?",
				answer:
					"TenantFlow runs on Supabase with TLS in transit and encryption at rest. Postgres row-level security isolates every landlord's data per request. Tenants never log in, so there are no extra access surfaces to manage. In Settings you can download your data or request account deletion at any time, including after your plan or trial ends. Deletion runs 30 days after the request, waits while a lease is active, and can be cancelled until then.",
			},
			{
				question: "What happens to my data if I cancel?",
				answer:
					"It stays in your account. Nothing is deleted unless you ask: after your plan or trial ends you can still download your data from Settings, or request account deletion there, which runs 30 days after the request.",
			},
			{
				question: "Are lease templates compliant for my state?",
				answer:
					"Lease templates available on the platform are guidance, not legal advice. State and municipal rules around fair housing, lead-paint disclosures, and security deposits change frequently — we recommend a final review by a local attorney before signing any lease.",
			},
		],
	},
	{
		category: "Pricing & ROI",
		questions: [
			{
				question: "Are there any hidden fees?",
				answer:
					"No. You pay the plan price on the pricing page, plus sales tax where it applies, which checkout shows before you pay. Lease e-sign volume scales with the plan you choose (Starter: 5/month, Growth: 25/month, Max: unlimited). Storage scales the same way (10GB / 50GB / unlimited, and 1GB on the Free plan).",
			},
			{
				question: "Can I try TenantFlow before I pay?",
				answer:
					"Yes — start the 14-day trial with no credit card required. It covers up to 10 properties and 25 units; lease e-sign and the Growth and Max features start when you choose a plan at checkout. When the trial ends, up to 3 properties and 3 units stay free. Cancel any time.",
			},
		],
	},
];
