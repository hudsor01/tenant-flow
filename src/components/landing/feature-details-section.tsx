import Link from "next/link";
import { getPricingPlan, type PlanId } from "#config/pricing";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatCount } from "#lib/formatters/count";
import { cn } from "#lib/utils";
import { FeatureRecording, type RecordingName } from "./feature-recording";

/**
 * What each feature does, in a few sentences of what a landlord actually does
 * with it (2026-11-24 SEO audit F8: the page was ~610 words, mostly mock
 * data). Every statement matches `src/lib/seo/llms-full-facts.ts`, the
 * product-fact list kept true of the shipped product; plan limits come from
 * `src/config/pricing.ts`. Each heading has an id, so other pages can link to
 * a feature.
 *
 * In the order a landlord meets the work: rent, the bank, deposits, leases,
 * repairs, paperwork, taxes. A feature with a `recording` shows the app doing
 * it; the rest follow together.
 */

export function planLimits(id: PlanId): string {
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
	recording?: { name: RecordingName; label: string };
}

const FEATURES: FeatureDetail[] = [
	{
		id: "financial-reporting",
		title: "See who paid and who still owes",
		paragraphs: [
			"Each lease has its own ledger. Once you start tracking a lease, a rent charge posts every month; you add other charges and log each payment you receive. Entries are corrected by reversal, never edited, so the history stays intact.",
			"The rent roll shows every unit's month on one page: charged, received and still owed. Mark several leases paid at once, and export the month as CSV or PDF. When rent passes its grace period you get an alert in the app, and by email on Growth and Max.",
		],
		guide: {
			label: "Track rent in a lease's ledger",
			slug: "track-rent-in-the-ledger",
		},
	},
	{
		id: "bank-import",
		title: "Turn a bank statement into rent and expenses",
		paragraphs: [
			"Download a CSV file from your bank and choose it in TenantFlow. Each deposit shows the rent it most likely paid, and a payer you matched once is suggested for the same lease next time. Each withdrawal can become an expense or link to one you already entered. Nothing is recorded until you confirm it, and you can undo a match. TenantFlow never connects to your bank.",
			"Add any other cost by property, unit, category and payee. On your phone, photograph the receipt and the expense form opens with it attached. One receipt can be split between properties. Costs that repeat, such as a mortgage or insurance, can add themselves monthly, quarterly or yearly.",
		],
		guide: {
			label: "Import a bank statement and match it to rent and expenses",
			slug: "import-a-bank-statement",
		},
		recording: {
			name: "bank-import",
			label:
				"Two bank deposits are matched to the tenants who sent them, and each one is recorded as rent.",
		},
	},
	{
		id: "security-deposits",
		title: "Return a deposit on time, with the math shown",
		paragraphs: [
			"Record the deposit you hold on each lease, apart from rent. Take out a deduction and link it to an expense or a room in the move-out inspection, then record what you returned.",
			"The lease shows the return deadline for the property's state, with its statute. A PDF letter lists the deposit, each deduction and the amount returned, for you to send. The deadline and the letter are for your records, not legal advice.",
		],
		guide: {
			label: "Record a deposit, deductions and a return",
			slug: "track-rent-in-the-ledger",
		},
		recording: {
			name: "deposit",
			label:
				"A $120 cleaning deduction is recorded against a Texas deposit, with its return deadline on screen.",
		},
	},
	{
		id: "maintenance-tracking",
		title: "Follow a repair from call to done",
		paragraphs: [
			"Log each repair request, set its priority and a scheduled date, assign a vendor, and attach photos and documents. Record what the repair cost, download a work-order PDF for the vendor, and mark the request complete. Every expense you record appears in your financial reports, by category and by property.",
			"Every plan emails you when a request is added or its status changes. Your vendors' contact details stay in one list, ready to assign.",
			"Move-in and move-out inspections record the property room by room, with photos, so a deposit decision rests on a dated record.",
			"When a tenant moves out, the turnover checklist follows the unit on one page: move-out day, inspection, repairs, deposit and ready to rent.",
		],
		recording: {
			name: "maintenance",
			label: "A dripping faucet request moves from Open to In Progress.",
		},
	},
	{
		id: "document-vault",
		title: "Find any document by typing its name",
		paragraphs: [
			"Upload PDFs and images, up to 10 MB each, to the Documents section of a property, lease, tenant, maintenance request or inspection, or as a receipt on an expense. Every file, each e-signed lease included, appears in one vault list.",
			"Search it by file name, and filter by the kind of record a file belongs to, by category and by upload date. Define your own categories, then download up to 500 files as one ZIP, such as a year of receipts for your accountant.",
		],
		guide: {
			label: "Upload and organize documents",
			slug: "upload-and-organize-documents",
		},
		recording: {
			name: "documents",
			label:
				"Typing receipt, then insurance, narrows nine documents to the ones that match.",
		},
	},
	{
		id: "tax-reports",
		title: "Get the year ready for your accountant",
		paragraphs: [
			"The Schedule E report puts each property's rent and expenses on the lines of the IRS form, as CSV or PDF, on every plan. It leaves out depreciation and doesn't decide what is deductible.",
			"TenantFlow builds an income statement, cash flow statement, balance sheet and year-end report from the ledger and every expense you record, by category and by property. Every plan exports them as CSV; Growth and Max add PDF year-end and tax-document exports.",
		],
		recording: {
			name: "schedule-e",
			label:
				"The Schedule E report lists rent and expenses for three properties, line by line as on the IRS form.",
		},
	},
	{
		id: "lease-management",
		title: "Leases and e-signing",
		paragraphs: [
			"Create a lease in a guided form with the property, unit, tenant, rent, deposit, dates and payment terms, then renew, end or terminate it. Reminders before a lease ends show in the app on every plan, and by email on Growth and Max.",
			"Send a lease for signature: the tenant signs from an emailed link with no account, you sign in the app, and the executed PDF with its signature audit certificate is filed on the lease and emailed to the tenant. Starter includes 5 signature requests a month and Growth 25; Max has no limit. E-signing starts once you choose a plan. A separate template builder assembles built-in clauses into a downloadable lease PDF.",
		],
		guide: {
			label: "Send a lease for e-signature",
			slug: "send-a-lease-for-e-signature",
		},
	},
	{
		id: "property-management",
		title: "Properties, units and key dates",
		paragraphs: [
			"Add each building and its units, with the rent amount and occupancy for every unit, or import a spreadsheet that has them all. A unit's status follows its leases, and the dashboard shows occupancy across the whole portfolio.",
			`The Free plan covers up to ${planLimits("free")}, the free trial and Starter up to ${planLimits("starter")}, Growth up to ${planLimits("growth")}, and Max has no limit. An account at its plan's cap sees an upgrade prompt when it adds one more.`,
			"Keep dates that matter for a property, such as insurance, licenses, property tax and inspections. A notification comes before each one is due, and on Growth and Max an email too. Once a month, a summary of last month's rent, occupancy, leases ending soon and open maintenance goes to your inbox, on every plan.",
		],
		guide: {
			label:
				"Import your properties, units, tenants and leases from a spreadsheet",
			slug: "import-properties-from-csv",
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
		id: "notices-and-forms",
		title: "Notices and printable forms",
		paragraphs: [
			"Create a late rent notice from the lease's ledger and download it as a PDF. On Growth and Max you can also email it to your tenant from TenantFlow, and replies go to you. Rent increase notices come from the lease as a PDF you deliver.",
			"Fill in and print lease violation and move-out notices, a rental application, an inspection checklist or a work order, with your own logo.",
		],
	},
];

function FeatureText({ feature }: { feature: FeatureDetail }) {
	return (
		<div className="flex flex-col gap-4">
			{feature.paragraphs.map((paragraph) => (
				<p
					key={paragraph}
					className="mb-0 leading-relaxed text-muted-foreground"
				>
					{paragraph}
				</p>
			))}
			{feature.guide && (
				<p className="mb-0">
					<Link
						href={`/help/${feature.guide.slug}`}
						className="text-primary-text underline decoration-current underline-offset-4 hover:no-underline"
					>
						{feature.guide.label}
					</Link>
				</p>
			)}
		</div>
	);
}

export function FeatureDetailsSection() {
	const recorded = FEATURES.filter((feature) => feature.recording);
	const [rent, ...others] = FEATURES.filter((feature) => !feature.recording);
	return (
		<>
			{/* The rent roll's recording is the one at the top of the page. */}
			{rent && (
				<section id={rent.id} className="scroll-mt-24 pb-16 lg:pb-24">
					<div className="mx-auto grid max-w-7xl gap-6 px-6 lg:grid-cols-12 lg:gap-12 lg:px-8">
						<h2 className="mb-0 text-balance text-3xl font-bold tracking-tight text-foreground lg:col-span-5 lg:text-4xl">
							{rent.title}
						</h2>
						<div className="lg:col-span-7">
							<FeatureText feature={rent} />
						</div>
					</div>
				</section>
			)}
			{recorded.map((feature, index) => (
				<section
					key={feature.id}
					id={feature.id}
					className={cn(
						"scroll-mt-20 py-16 lg:py-24",
						index % 2 === 0 && "bg-muted/40",
					)}
				>
					<div className="mx-auto grid max-w-7xl items-start gap-8 px-6 lg:grid-cols-12 lg:gap-12 lg:px-8">
						<div className="lg:col-span-5">
							<h2 className="mb-5 text-balance text-3xl font-bold tracking-tight text-foreground lg:text-4xl">
								{feature.title}
							</h2>
							<FeatureText feature={feature} />
						</div>
						{feature.recording && (
							<FeatureRecording
								{...feature.recording}
								className="mx-auto max-w-md sm:max-w-none lg:col-span-7"
							/>
						)}
					</div>
				</section>
			))}
			<section className="py-16 lg:py-24">
				<div className="mx-auto max-w-7xl px-6 lg:px-8">
					<h2 className="mb-10 text-balance text-3xl font-bold tracking-tight text-foreground lg:text-4xl">
						The records behind it
					</h2>
					<div className="grid gap-x-12 gap-y-12 md:grid-cols-2">
						{others.map((feature) => (
							<div key={feature.id} id={feature.id} className="scroll-mt-24">
								<h3 className="mb-3 text-xl font-bold text-foreground">
									{feature.title}
								</h3>
								<FeatureText feature={feature} />
							</div>
						))}
					</div>
				</div>
			</section>
		</>
	);
}
