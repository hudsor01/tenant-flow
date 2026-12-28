import Link from "next/link";
import { getPricingPlan, type PlanId } from "#config/pricing";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatCount } from "#lib/formatters/count";

/**
 * What each feature does, in a few sentences of what a landlord actually does
 * with it (2026-11-24 SEO audit F8: the page was ~610 words, mostly mock
 * data). Every statement matches `src/lib/seo/llms-full-facts.ts`, the
 * product-fact list kept true of the shipped product; plan limits come from
 * `src/config/pricing.ts`. Each heading has an id, so other pages can link to
 * a feature.
 */

function planLimits(id: PlanId): string {
	const plan = getPricingPlan(id);
	if (!plan) throw new DiagnosticError(`feature details: no "${id}" plan`);
	return `${formatCount(plan.limits.properties, "property", "properties")} and ${formatCount(plan.limits.units, "unit")}`;
}

interface FeatureDetail {
	id: string;
	title: string;
	paragraphs: string[];
	/** The Help Center article for it (SEO audit HC7). */
	guide?: { label: string; slug: string };
}

const FEATURES: FeatureDetail[] = [
	{
		id: "property-management",
		title: "Property management",
		paragraphs: [
			"Add each building and its units, with the rent amount and occupancy for every unit. A unit's status follows its leases, and the dashboard shows occupancy across the whole portfolio.",
			`Starter covers up to ${planLimits("starter")}, Growth up to ${planLimits("growth")}, and Max has no limit. An account at its plan's cap sees an upgrade prompt when it adds one more.`,
			"Keep dates that matter for a property, such as insurance, licenses, property tax and inspections. A notification comes before each one is due, and on Growth and Max an email too. Once a month, a summary of last month's rent, occupancy, leases ending soon and open maintenance goes to your inbox, on every plan.",
		],
		guide: {
			label:
				"Import your properties, units, tenants and leases from a CSV file",
			slug: "import-properties-from-csv",
		},
	},
	{
		id: "document-vault",
		title: "Document vault",
		paragraphs: [
			"Upload PDFs and images, up to 10 MB each, to the Documents section of a property, lease, tenant, maintenance request or inspection, or as a receipt on an expense. Every file, each e-signed lease included, appears in one vault list.",
			"Search it by file name, and filter by the kind of record a file belongs to, by category and by upload date. Define your own categories, then download up to 500 files as one ZIP, such as a year of receipts for your accountant.",
		],
		guide: {
			label: "Upload and organize documents",
			slug: "upload-and-organize-documents",
		},
	},
	{
		id: "tenant-records",
		title: "Tenant records and applications",
		paragraphs: [
			"Keep each tenant's contact details, an emergency contact, their linked leases and uploaded documents, and a move-out date and reason. Tenants are records you own, not users: they never get a login.",
			"Applicants apply through a shareable link for a unit, without an account. Set each application's status, keep private notes on it, and convert an approved applicant into a tenant record. TenantFlow runs no credit, background or eviction checks.",
			"Each tenant's page keeps a history of calls, texts, visits, letters and notes you log, with the date and time. On Growth and Max you can also email a tenant from that page; a copy stays in the history and replies go to you.",
		],
		guide: {
			label: "Add a tenant and create a lease",
			slug: "add-a-tenant-and-create-a-lease",
		},
	},
	{
		id: "maintenance-tracking",
		title: "Maintenance and inspections",
		paragraphs: [
			"Log each repair request, set its priority and a scheduled date, assign a vendor, and attach photos and documents. Record what the repair cost, download a work-order PDF for the vendor, and mark the request complete. Every expense you record appears in your financial reports, by category and by property.",
			"Every plan emails you when a request is added or its status changes. Your vendors' contact details stay in one list, ready to assign.",
			"Move-in and move-out inspections record the property room by room, with photos, so a deposit decision rests on a dated record.",
			"When a tenant moves out, the turnover checklist follows the unit on one page: move-out day, inspection, repairs, deposit and ready to rent.",
		],
	},
	{
		id: "lease-management",
		title: "Lease management and e-signing",
		paragraphs: [
			"Create a lease in a guided form with the property, unit, tenant, rent, deposit, dates and payment terms, then renew, end or terminate it. Reminders before a lease ends show in the app on every plan, and by email on Growth and Max.",
			"On Growth and Max, send a lease for signature: the tenant signs from an emailed link with no account, you sign in the app, and the executed PDF with its signature audit certificate is filed on the lease and emailed to the tenant. Growth includes 25 signature requests a month; Max has no limit. A separate template builder assembles built-in clauses into a downloadable lease PDF.",
		],
		guide: {
			label: "Send a lease for e-signature",
			slug: "send-a-lease-for-e-signature",
		},
	},
	{
		id: "financial-reporting",
		title: "Rent ledger, rent roll and financial reports",
		paragraphs: [
			"Each lease has its own ledger. Once you start tracking a lease, a rent charge posts every month; you add other charges and log each payment you receive. Entries are corrected by reversal, never edited, so the history stays intact.",
			"The rent roll shows every unit's month on one page: charged, received and still owed. Mark several leases paid at once, and export the month as CSV or PDF. When rent passes its grace period you get an alert in the app, and by email on Growth and Max.",
			"TenantFlow builds an income statement, cash flow statement, balance sheet and year-end report from the ledger and every expense you record, by category and by property. Every plan exports them as CSV; Growth and Max add PDF year-end and tax-document exports.",
			"The Schedule E report puts each property's rent and expenses on the lines of the IRS form, as CSV or PDF, on every plan. It leaves out depreciation and doesn't decide what is deductible.",
		],
		guide: {
			label: "Track rent in a lease's ledger",
			slug: "track-rent-in-the-ledger",
		},
	},
	{
		id: "bank-import",
		title: "Bank statement import and expenses",
		paragraphs: [
			"Download a CSV file from your bank and choose it in TenantFlow. Each deposit shows the rent it most likely paid, and each withdrawal can become an expense or link to one you already entered. Nothing is recorded until you confirm it, and you can undo a match. TenantFlow never connects to your bank.",
			"Add any other cost by property, unit, category and payee, and attach its receipt. Costs that repeat, such as a mortgage or insurance, can add themselves monthly, quarterly or yearly.",
		],
		guide: {
			label: "Import a bank statement and match it to rent and expenses",
			slug: "import-a-bank-statement",
		},
	},
	{
		id: "security-deposits",
		title: "Security deposits",
		paragraphs: [
			"Record the deposit you hold on each lease, apart from rent. Take out a deduction and link it to an expense or a room in the move-out inspection, then record what you returned.",
			"The lease shows the return deadline for the property's state, with its statute. A PDF letter lists the deposit, each deduction and the amount returned, for you to send. The deadline and the letter are for your records, not legal advice.",
		],
		guide: {
			label: "Record a deposit, deductions and a return",
			slug: "track-rent-in-the-ledger",
		},
	},
	{
		id: "notices-and-forms",
		title: "Notices and printable forms",
		paragraphs: [
			"Create a late rent notice from the lease's ledger and download it as a PDF. On Growth and Max you can also email it to your tenant from TenantFlow, and replies go to you. Rent increase notices come from the lease as a PDF you deliver.",
			"Fill in and print lease violation and move-out notices, a rental application, an inspection checklist or a work order, with your own logo.",
		],
	},
];

export function FeatureDetailsSection() {
	return (
		<section className="section-spacing">
			<div className="mx-auto max-w-4xl px-6 lg:px-8">
				<h2 className="mb-4 text-center text-3xl font-bold tracking-tight text-foreground lg:text-4xl">
					What each feature does
				</h2>
				<p className="mx-auto mb-12 max-w-2xl text-center text-lg text-muted-foreground">
					The work each part of TenantFlow takes off your plate, and what it
					doesn&apos;t do.
				</p>
				<div className="space-y-10">
					{FEATURES.map((feature) => (
						<div key={feature.id} id={feature.id} className="scroll-mt-24">
							<h3 className="mb-3 text-xl font-semibold text-foreground">
								{feature.title}
							</h3>
							<div className="flex flex-col gap-3">
								{feature.paragraphs.map((paragraph) => (
									<p
										key={paragraph}
										className="mb-0 leading-relaxed text-muted-foreground"
									>
										{paragraph}
									</p>
								))}
								{feature.guide && (
									<p className="mb-0 text-sm">
										<span className="text-muted-foreground">How to: </span>
										<Link
											href={`/help/${feature.guide.slug}`}
											className="text-primary-text underline underline-offset-4 hover:no-underline"
										>
											{feature.guide.label}
										</Link>
									</p>
								)}
							</div>
						</div>
					))}
				</div>
			</div>
		</section>
	);
}
