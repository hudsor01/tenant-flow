/**
 * Every feature a landlord gets, and what each plan includes. One list, two
 * readers: the pricing page's comparison table and the features page's full
 * list, so neither can name a feature the other leaves out.
 *
 * Add a row when a feature ships. `src/config/__tests__/plan-features.test.ts`
 * fails when a page in the app's menu has no row here.
 *
 * Only what the app does today: a plan value is what the server enforces
 * (`GROWTH_AND_MAX_PLANS`, `ESIGN_PLANS`, the owner email gate, the plan caps), and every
 * other row checks no plan.
 */

import { formatCount } from "#lib/formatters/count";

export type PlanFeatureValue = boolean | string;

export interface PlanFeatureRow {
	name: string;
	/** What it does, in a sentence. */
	detail: string;
	free: PlanFeatureValue;
	starter: PlanFeatureValue;
	growth: PlanFeatureValue;
	max: PlanFeatureValue;
}

export interface PlanFeatureCategory {
	category: string;
	features: PlanFeatureRow[];
	/** Open on load in the comparison table; every other one starts closed. */
	defaultOpen?: boolean;
}

const EVERY_PLAN = {
	free: true,
	starter: true,
	growth: true,
	max: true,
} as const;
const GROWTH_AND_MAX = {
	free: false,
	starter: false,
	growth: true,
	max: true,
} as const;

export const PLAN_FEATURES: PlanFeatureCategory[] = [
	{
		category: "Property Management",
		defaultOpen: true,
		features: [
			{
				name: "Properties",
				detail: "Addresses, photos, purchase details and documents for each.",
				free: "3",
				starter: "10",
				growth: "20",
				max: "Unlimited",
			},
			{
				name: "Units",
				detail: "Rent amount and occupancy for each unit.",
				free: "3",
				starter: "25",
				growth: "100",
				max: "Unlimited",
			},
			{
				name: "Tenant records",
				detail:
					"Contact details, emergency contact, leases and documents. Tenants never get a login.",
				free: "Unlimited",
				starter: "Unlimited",
				growth: "Unlimited",
				max: "Unlimited",
			},
			{
				name: "Portfolio dashboard",
				detail:
					"Occupancy, scheduled rent, open repairs, leases ending soon and what needs attention.",
				...EVERY_PLAN,
			},
			{
				name: "Monthly summary by email",
				detail:
					"Last month's rent, occupancy, leases ending soon and open maintenance.",
				...EVERY_PLAN,
			},
			{
				name: "Key dates",
				detail:
					"Insurance, licenses, property tax and inspections, with a notification before each is due.",
				...EVERY_PLAN,
			},
			{
				name: "Key date reminders by email",
				detail: "The same reminder in your inbox.",
				...GROWTH_AND_MAX,
			},
			{
				name: "Spreadsheet import",
				detail:
					"Bring in properties, units, tenants and leases from one Excel or CSV file.",
				...EVERY_PLAN,
			},
		],
	},
	{
		// The rent ledger, the Rent Roll page with its exports, and the in-app
		// alert check no plan; the alert email is Growth and Max only (the
		// owner email gate). Open on load, so its rows show without a click.
		category: "Rent Tracking",
		defaultOpen: true,
		features: [
			{
				name: "Rent ledger for each lease",
				detail:
					"Charges, payments you received and a running balance. Rent posts each month once you start tracking.",
				...EVERY_PLAN,
			},
			{
				name: "Monthly rent roll (charged, received, owed per unit)",
				detail: "Every unit's month on one page.",
				...EVERY_PLAN,
			},
			{
				name: "Paid and late tags",
				detail: "Late counts from the end of each lease's grace period.",
				...EVERY_PLAN,
			},
			{
				name: "Mark several leases paid at once",
				detail: "Pick the leases, then one date and payment method.",
				...EVERY_PLAN,
			},
			{
				name: "Rent roll CSV and PDF export",
				detail: "Download the month you are looking at.",
				...EVERY_PLAN,
			},
			{
				name: "In-app late-rent alerts",
				detail: "A notification when rent passes its grace period.",
				...EVERY_PLAN,
			},
			{
				name: "Late-rent alerts by email",
				detail: "The same alert in your inbox.",
				...GROWTH_AND_MAX,
			},
		],
	},
	{
		category: "Bank Import",
		features: [
			{
				name: "Bank statement import (CSV)",
				detail:
					"Choose the file you download from your bank. TenantFlow never connects to your bank.",
				...EVERY_PLAN,
			},
			{
				name: "Match deposits to rent",
				detail:
					"See which tenant a deposit likely came from, then confirm it to update the ledger.",
				...EVERY_PLAN,
			},
			{
				name: "Match withdrawals to expenses",
				detail:
					"Record a withdrawal as an expense, or link one you already entered.",
				...EVERY_PLAN,
			},
			{
				name: "Undo any match",
				detail: "Nothing is recorded until you confirm it.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Security Deposits",
		features: [
			{
				name: "Deposits held for each lease",
				detail: "Kept apart from rent, with where the money is held.",
				...EVERY_PLAN,
			},
			{
				name: "Deductions and returns",
				detail:
					"Link a deduction to an expense or a room in the move-out inspection.",
				...EVERY_PLAN,
			},
			{
				name: "State return deadlines",
				detail:
					"Your state's rule with its statute, for all 50 states and DC. Not legal advice.",
				...EVERY_PLAN,
			},
			{
				name: "Itemized deposit letter (PDF)",
				detail: "Lists the deposit, each deduction and what you returned.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Leases",
		// The renewal reminder shows in the app on every plan and goes by email
		// on Growth and Max (send-lease-reminders: the owner email gate).
		features: [
			{
				name: "Lease management",
				detail:
					"Create, renew, end or terminate a lease, or mark one signed on paper.",
				...EVERY_PLAN,
			},
			{
				name: "Lease template builder",
				detail: "Assemble built-in clauses into a lease PDF.",
				...EVERY_PLAN,
			},
			{
				name: "E-sign leases",
				detail:
					"Your tenant signs from an emailed link with no account. The signed PDF is filed on the lease.",
				free: false,
				starter: "5 / mo",
				growth: "25 / mo",
				max: "Unlimited",
			},
			{
				name: "In-app renewal reminders",
				detail: "A notification before a lease ends.",
				...EVERY_PLAN,
			},
			{
				name: "Renewal reminders by email",
				detail: "The same reminder in your inbox.",
				...GROWTH_AND_MAX,
			},
		],
	},
	{
		category: "Applications",
		features: [
			{
				name: "Rental applications by link",
				detail: "Share a link for a unit. Applicants need no account.",
				...EVERY_PLAN,
			},
			{
				name: "Application status and private notes",
				detail:
					"Turn an approved applicant into a tenant record. TenantFlow runs no credit or background checks.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Notices and Forms",
		features: [
			{
				name: "Late rent notices (PDF)",
				detail: "Filled in from the lease's ledger.",
				...EVERY_PLAN,
			},
			{
				name: "Late rent notices emailed to your tenant",
				detail: "Send the notice from TenantFlow. Replies go to you.",
				...GROWTH_AND_MAX,
			},
			{
				name: "Rent increase notices (PDF)",
				detail: "Made from a lease, with the new rent and its start date.",
				...EVERY_PLAN,
			},
			{
				name: "Printable forms with your logo",
				detail:
					"Lease violation and move-out notices, rental application, inspection and work order.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Tenant Communication",
		features: [
			{
				name: "Communication history",
				detail:
					"Log calls, texts, visits, letters and notes on a tenant, with the date and time.",
				...EVERY_PLAN,
			},
			{
				name: "Email a tenant",
				detail:
					"Send it from the tenant's page. A copy is saved in the history and replies go to you.",
				...GROWTH_AND_MAX,
			},
		],
	},
	{
		category: "Maintenance",
		features: [
			{
				name: "Work order tracking",
				detail:
					"Priority, scheduled date, costs and a work order PDF for each repair.",
				...EVERY_PLAN,
			},
			{
				name: "Kanban workflow board",
				detail: "Move a repair from open to done, or use the table.",
				...EVERY_PLAN,
			},
			{
				name: "Photo attachments",
				detail: "Keep photos and documents on the request.",
				...EVERY_PLAN,
			},
			{
				name: "Vendor list",
				detail: "Save the vendors you use and assign them to repairs.",
				...EVERY_PLAN,
			},
			{
				name: "Repair updates by email",
				detail: "When a request is added or its status changes.",
				...EVERY_PLAN,
			},
			{
				name: "Move-in and move-out inspections",
				detail: "Condition and photos, room by room.",
				...EVERY_PLAN,
			},
			{
				name: "Unit turnover checklist",
				detail:
					"Move-out day, inspection, repairs, deposit and ready to rent, on one page.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Expenses",
		features: [
			{
				name: "Expense tracking",
				detail: "Any cost, by property, unit, category and payee.",
				...EVERY_PLAN,
			},
			{
				name: "Recurring expenses",
				detail:
					"Mortgage, insurance or HOA fees added monthly, quarterly or yearly.",
				...EVERY_PLAN,
			},
			{
				name: "Receipts on expenses",
				detail:
					"Photograph one with your phone or attach a PDF, and split it between properties.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Document Vault",
		features: [
			{
				name: "Per-entity storage (property, lease, tenant, maintenance, inspection)",
				detail: "Files stay with the record they belong to.",
				...EVERY_PLAN,
			},
			{
				name: "Global text search",
				detail: "Find a document by its name across the portfolio.",
				...EVERY_PLAN,
			},
			{
				name: "Multi-select category + date-range filters",
				detail: "Narrow the vault to a year or a kind of document.",
				...EVERY_PLAN,
			},
			{
				name: "Bulk-download as zip (cap 500 docs/request)",
				detail: "One folder for your accountant.",
				...EVERY_PLAN,
			},
			{
				name: "Custom user-defined categories",
				detail: "Name your own document categories.",
				...EVERY_PLAN,
			},
			{
				name: "Storage quota",
				detail: "Space for PDFs and images.",
				free: "1GB",
				starter: "10GB",
				growth: "50GB",
				max: "Unlimited",
			},
		],
	},
	{
		category: "Reporting & Analytics",
		features: [
			{
				name: "Income statement, cash flow and balance sheet",
				detail: "For the period you choose, with CSV downloads.",
				...EVERY_PLAN,
			},
			{
				name: "Expense and year-end reports",
				detail: "By category and by property, with CSV downloads.",
				...EVERY_PLAN,
			},
			{
				name: "Schedule E report",
				detail:
					"Rent and expenses for each property on the lines of the IRS form, as CSV or PDF.",
				...EVERY_PLAN,
			},
			{
				name: "PDF and Excel report builder",
				detail: "Financial, property, lease and maintenance reports.",
				...EVERY_PLAN,
			},
			{
				name: "Year-end and tax-document PDFs",
				detail: "Rent received and expenses by category for a tax year.",
				...GROWTH_AND_MAX,
			},
			{
				name: "Occupancy analytics",
				detail: "Occupancy and rent received for each property.",
				...EVERY_PLAN,
			},
			{
				name: "Lease profitability",
				detail: "Rent received less expenses, lease by lease.",
				...EVERY_PLAN,
			},
			{
				name: "Financial analytics export",
				detail: "Download the financial analytics page.",
				...GROWTH_AND_MAX,
			},
		],
	},
	{
		category: "Account & Security",
		features: [
			{
				name: "Two-factor sign-in",
				detail: "Add a code from an authenticator app to your password.",
				...EVERY_PLAN,
			},
			{
				name: "Search across your records",
				detail: "Jump to any property, unit, tenant, lease, repair or vendor.",
				...EVERY_PLAN,
			},
			{
				name: "Notification settings",
				detail: "Choose which alerts also come by email.",
				...EVERY_PLAN,
			},
			{
				name: "Download or delete your data",
				detail: "From Settings, even after your plan ends.",
				...EVERY_PLAN,
			},
		],
	},
	{
		category: "Support",
		features: [
			{
				name: "Email support",
				detail: "During US business hours.",
				...EVERY_PLAN,
			},
			{
				name: "Priority email support",
				detail: "Answered ahead of other email.",
				...GROWTH_AND_MAX,
			},
		],
	},
];

/**
 * Which plans have a feature, in words, or null when every plan has it alike:
 * "Growth and Max" or
 * "Free 3, Starter 10, Growth 20, Max Unlimited".
 */
export function planNote(feature: PlanFeatureRow): string | null {
	const { free, starter, growth, max } = feature;
	if (free === starter && starter === growth && growth === max) return null;
	if (starter === false && growth === true) return "Growth and Max";
	return [
		["Free", free],
		["Starter", starter],
		["Growth", growth],
		["Max", max],
	]
		.filter(([, value]) => value !== false)
		.map(([plan, value]) => `${plan} ${value}`)
		.join(", ");
}

/** "57 features": the list's own count, so no page states a stale one. */
export function planFeatureCount(): string {
	const count = PLAN_FEATURES.reduce(
		(sum, group) => sum + group.features.length,
		0,
	);
	return formatCount(count, "feature");
}
