import { formatDate, formatLocalYmd } from "#lib/formatters/date";
import type { USState } from "#types/lease-generator.types";
import { formatCents } from "../../lib/utils/currency";

export interface LeaseTemplateClause {
	id: string;
	title: string;
	description: string;
	tooltip: string;
	defaultSelected: boolean;
	body: string;
	stateLimitation?: USState[];
	requiresOption?: "includeStateDisclosures" | "includeFederalDisclosures";
}

export interface LeaseTemplateSection {
	id: string;
	title: string;
	description: string;
	clauses: LeaseTemplateClause[];
}

export interface LeaseTemplateStateRule {
	state: USState;
	stateName: string;
	notices: string[];
	recommendedClauses?: string[];
}

export interface LeaseTemplateSchema {
	version: string;
	sections: LeaseTemplateSection[];
	stateRules: Record<USState, LeaseTemplateStateRule>;
	federalNotices: string[];
	glossary: Record<string, string>;
}

export interface LeaseTemplateSelections {
	state: USState;
	selectedClauses: string[];
	includeStateDisclosures: boolean;
	includeFederalDisclosures: boolean;
}

export interface LeaseTemplateContext {
	ownerName: string;
	ownerAddress: string;
	tenantNames: string;
	propertyAddress: string;
	propertyState: USState;
	rent_amountCents: number;
	rent_amountFormatted: string;
	rentDueDay: number;
	rentDueDayOrdinal: string;
	security_depositCents: number;
	security_depositFormatted: string;
	leasestart_dateISO: string;
	leaseEndDateISO?: string;
	leasestart_dateFormatted: string;
	leaseEndDateFormatted?: string;
	late_fee_amountCents?: number;
	late_fee_amountFormatted?: string;
	gracePeriodDays?: number;
	formattedDateGenerated: string;
}

export interface LeaseTemplatePreviewRequest {
	selections: LeaseTemplateSelections;
	context: LeaseTemplateContext;
}

/**
 * Escape HTML special characters to prevent injection attacks
 */
function escapeHtml(unsafe: string): string {
	return unsafe
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#039;");
}

export const stateNames: Record<USState, string> = {
	AL: "Alabama",
	AK: "Alaska",
	AZ: "Arizona",
	AR: "Arkansas",
	CA: "California",
	CO: "Colorado",
	CT: "Connecticut",
	DE: "Delaware",
	FL: "Florida",
	GA: "Georgia",
	HI: "Hawaii",
	ID: "Idaho",
	IL: "Illinois",
	IN: "Indiana",
	IA: "Iowa",
	KS: "Kansas",
	KY: "Kentucky",
	LA: "Louisiana",
	ME: "Maine",
	MD: "Maryland",
	MA: "Massachusetts",
	MI: "Michigan",
	MN: "Minnesota",
	MS: "Mississippi",
	MO: "Missouri",
	MT: "Montana",
	NE: "Nebraska",
	NV: "Nevada",
	NH: "New Hampshire",
	NJ: "New Jersey",
	NM: "New Mexico",
	NY: "New York",
	NC: "North Carolina",
	ND: "North Dakota",
	OH: "Ohio",
	OK: "Oklahoma",
	OR: "Oregon",
	PA: "Pennsylvania",
	RI: "Rhode Island",
	SC: "South Carolina",
	SD: "South Dakota",
	TN: "Tennessee",
	TX: "Texas",
	UT: "Utah",
	VT: "Vermont",
	VA: "Virginia",
	WA: "Washington",
	WV: "West Virginia",
	WI: "Wisconsin",
	WY: "Wyoming",
	DC: "District of Columbia",
};

function formatOrdinal(input: number) {
	const suffixes = ["th", "st", "nd", "rd"];
	const v = input % 100;
	const suffix = suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0];
	return `${input}${suffix}`;
}

// The two dates depend on the owner's day, so createDefaultContext computes
// them when it is called (66.3.1): computed here they would be the UTC day
// (a day ahead after 18:00 CST) and frozen at module load.
const DEFAULT_CONTEXT: Omit<
	LeaseTemplateContext,
	"leasestart_dateISO" | "leasestart_dateFormatted" | "formattedDateGenerated"
> = {
	ownerName: "Owner Name",
	ownerAddress: "123 Main Street, Suite 200, Austin, TX 78701",
	tenantNames: "Tenant One; Tenant Two",
	propertyAddress: "456 Elm Street, Austin, TX 78701",
	propertyState: "TX",
	rent_amountCents: 180000,
	rent_amountFormatted: formatCents(180000),
	rentDueDay: 1,
	rentDueDayOrdinal: formatOrdinal(1),
	security_depositCents: 180000,
	security_depositFormatted: formatCents(180000),
	late_fee_amountCents: 5000,
	late_fee_amountFormatted: formatCents(5000),
	gracePeriodDays: 5,
};

export const leaseTemplateSchema: LeaseTemplateSchema = {
	version: "2.0",
	sections: [
		{
			id: "parties",
			title: "Parties & Premises",
			description:
				"Identifies the parties entering into the agreement and the property covered by the lease.",
			clauses: [
				{
					id: "parties-introduction",
					title: "Lease Introduction",
					description:
						"Introduces the Owner and Tenant along with the effective date of the agreement.",
					tooltip:
						"This clause formally states who is entering into the lease and establishes the official name of the agreement.",
					defaultSelected: true,
					body: `<p>This Residential Lease Agreement ("Agreement") is entered into on {{formattedDateGenerated}} between <strong>{{ownerName}}</strong> ("Owner") and <strong>{{tenantNames}}</strong> ("Tenant").</p>`,
				},
				{
					id: "property-description",
					title: "Premises Description",
					description:
						"Describes the physical property and what is included in the lease.",
					tooltip:
						"Defines the exact property being rented to avoid disputes over what is included.",
					defaultSelected: true,
					body: `<p>The Owner leases to the Tenant the residential premises located at <strong>{{propertyAddress}}</strong> (the "Premises") together with all improvements, fixtures, and appurtenances.</p>`,
				},
				{
					id: "occupancy-limit",
					title: "Occupancy Limit",
					description:
						"Specifies who may reside at the premises and limits subletting.",
					tooltip:
						"Helps prevent unauthorized occupants and protects against overcrowding violations.",
					defaultSelected: true,
					body: `<p>Occupancy of the Premises is limited to the Tenant(s) named above and their immediate family. No other persons may reside at the Premises without the prior written consent of the Owner.</p>`,
				},
			],
		},
		{
			id: "financial",
			title: "Financial Terms",
			description:
				"Sets out the rent, deposits, fees, and payment schedules required under the lease.",
			clauses: [
				{
					id: "rent-payment",
					title: "Rent Payment Schedule",
					description: "Defines rent amount, due date, and payment method.",
					tooltip:
						"Rent is due by 5:00 PM on the due day, by electronic transfer or another method the Owner approves.",
					defaultSelected: true,
					body: `<p>Tenant agrees to pay monthly rent of <strong>{{rent_amountFormatted}}</strong>, due on the <strong>{{rentDueDayOrdinal}}</strong> day of each month by 5:00 PM. Rent shall be paid via electronic transfer or other method approved by the Owner.</p>`,
				},
				{
					id: "late-fee",
					title: "Late Fees & Grace Period",
					description:
						"Explains when late fees apply and grace period duration.",
					tooltip:
						"Late fees must comply with state law; this clause sets the grace period and late fee amount.",
					defaultSelected: true,
					body: `<p>If rent is not received within {{gracePeriodDays}} days after the due date, a late fee of <strong>{{late_fee_amountFormatted}}</strong> may be assessed. Continued non-payment may result in additional remedies permitted by law.</p>`,
				},
				{
					id: "security-deposit",
					title: "Security Deposit",
					description: "Details deposit amount and return conditions.",
					tooltip:
						"Security deposit rules are heavily regulated; this clause reflects the base requirement for most states.",
					defaultSelected: true,
					body: `<p>Tenant has paid a security deposit of <strong>{{security_depositFormatted}}</strong> upon execution of this Agreement. The deposit shall be held to secure Tenant’s performance and will be returned less lawful deductions within the time period prescribed by {{stateName}} law.</p>`,
				},
			],
		},
		{
			id: "use-and-care",
			title: "Use, Care & Maintenance",
			description:
				"Allocates maintenance responsibilities and establishes rules of conduct.",
			clauses: [
				{
					id: "maintenance-responsibilities",
					title: "Maintenance Responsibilities",
					description:
						"Outlines the responsibilities for upkeep and repairs for Owner and Tenant.",
					tooltip:
						"Clarifies who must handle routine maintenance and prevents disputes over repairs.",
					defaultSelected: true,
					body: `<p>Tenant shall maintain the Premises in a clean and sanitary condition and promptly notify Owner of conditions requiring repair. Owner will maintain major structural, plumbing, heating, and electrical systems in good working order.</p>`,
				},
				{
					id: "utilities",
					title: "Utilities & Services",
					description:
						"Specifies who pays for utilities and services related to the property.",
					tooltip:
						"Important to clarify utility obligations up front to avoid billing disputes or service interruptions.",
					defaultSelected: true,
					body: `<p>The Tenant is responsible for all utilities and services supplied to the Premises, except where otherwise required by law. Owner shall ensure utility services are active on the commencement date.</p>`,
				},
				{
					id: "owner-entry",
					title: "Owner Entry Rights",
					description:
						"Provides notice requirements and acceptable reasons for Owner entry.",
					tooltip:
						"Most states mandate advance notice for non-emergency entry; this clause mirrors typical statutory requirements.",
					defaultSelected: true,
					body: `<p>Owner may enter the Premises upon providing reasonable notice (at least 24 hours except in emergencies) for repairs, inspections, or to show the Premises to prospective tenants or buyers.</p>`,
				},
			],
		},
		{
			id: "policy",
			title: "Policies & Rules",
			description: "Covers pets, smoking, guests, and other house rules.",
			clauses: [
				{
					id: "pet-policy",
					title: "Pet Policy",
					description:
						"States whether pets are permitted and applicable terms.",
					tooltip:
						"Pet policies should be explicit to avoid unapproved animals and detail deposits or fees.",
					defaultSelected: true,
					body: `<p>Pets are permitted only with prior written consent of the Owner. Approved pets may require an additional deposit or monthly fee as allowed by law. Service and assistance animals are accommodated in accordance with federal and state regulations.</p>`,
				},
				{
					id: "smoking-policy",
					title: "Smoking Policy",
					description:
						"Sets restrictions on smoking within the property and common areas.",
					tooltip:
						"Clarifies smoking rules and provides grounds for addressing violations.",
					defaultSelected: false,
					body: `<p>Smoking, including vaping and electronic cigarettes, is not permitted inside the Premises. Designated outdoor areas may be used provided smoke does not infiltrate the building or disturb neighbors.</p>`,
				},
				{
					id: "guest-policy",
					title: "Guest Policy",
					description:
						"Sets limits on guest stays to prevent unauthorized long-term occupants.",
					tooltip:
						"Helps differentiate between guests and unapproved occupants, protecting against subletting without consent.",
					defaultSelected: false,
					body: `<p>Guests staying more than 14 cumulative days in a calendar year must receive written approval from Owner. Tenant remains fully responsible for guests’ conduct and compliance with this Agreement.</p>`,
				},
			],
		},
		{
			id: "compliance",
			title: "Legal Compliance",
			description:
				"Addresses legal compliance, default remedies, and disclosure obligations.",
			clauses: [
				{
					id: "default-remedies",
					title: "Default & Remedies",
					description:
						"Explains what happens if tenant violates the lease or fails to pay rent.",
					tooltip:
						"Outlines the steps Owner may take upon default and protects Owner's right to enforce the lease.",
					defaultSelected: true,
					body: `<p>Failure to pay rent or abide by this Agreement constitutes a default. Owner may pursue all remedies permitted by {{stateName}} law, including termination and eviction, after providing any required notices.</p>`,
				},
				{
					id: "lead-paint-disclosure",
					title: "Lead-Based Paint Disclosure",
					description:
						"Adds a lead-paint warning and the tenant’s acknowledgment of the EPA lead pamphlet for pre-1978 housing. Complete the federal lead disclosure form separately.",
					tooltip:
						"Federal law mandates disclosure for pre-1978 housing; include when applicable.",
					defaultSelected: false,
					requiresOption: "includeFederalDisclosures",
					body: `<p><strong>Lead Warning Statement:</strong> Housing built before 1978 may contain lead-based paint. Exposure to lead dust or chips can cause health problems, especially in children and pregnant women. Tenant acknowledges receipt of the EPA pamphlet “Protect Your Family From Lead in Your Home.”</p>`,
				},
				{
					id: "state-specific-disclosures",
					title: "State-Specific Disclosures",
					description:
						"Adds an acknowledgment of state disclosures. Attach your state’s required disclosures yourself.",
					tooltip:
						"Many states require specific language covering mold, bedbugs, flooding, and other hazards.",
					defaultSelected: true,
					requiresOption: "includeStateDisclosures",
					body: `<p><strong>State Disclosures:</strong> The Tenant acknowledges the additional disclosures and acknowledgements required by {{stateName}} law, which the Owner provides separately.</p>`,
				},
			],
		},
	],
	stateRules: {
		CA: {
			state: "CA",
			stateName: stateNames.CA,
			notices: [
				"California Civil Code §1950.5, as amended by AB 12, limits security deposits collected on or after July 1, 2024 to one month’s rent, or two months’ rent for certain small landlords.",
				"California requires a written disclosure if the property is within one mile of a former military base that handled munitions.",
				"Tenants in California must receive notice before pesticide application inside the unit.",
			],
			recommendedClauses: ["state-specific-disclosures", "late-fee"],
		},
		NY: {
			state: "NY",
			stateName: stateNames.NY,
			notices: [
				"New York Real Property Law §238-a limits late fees to $50 or 5% of monthly rent, whichever is less.",
				"Security deposits must be returned within 14 days of lease termination with an itemized receipt.",
				"Rent-stabilized units require additional rider disclosures under DHCR regulations.",
			],
			recommendedClauses: ["state-specific-disclosures"],
		},
		IL: {
			state: "IL",
			stateName: stateNames.IL,
			notices: [
				"Chicago’s Residential Landlord and Tenant Ordinance imposes additional duties on most rentals within Chicago city limits; owner-occupied buildings with six or fewer units are exempt.",
				"In Chicago, that ordinance requires security deposits to be held in a federally insured, interest-bearing account at an Illinois financial institution.",
				"Mold disclosure and pamphlet delivery are recommended for older multifamily properties.",
			],
			recommendedClauses: ["state-specific-disclosures"],
		},
		TX: {
			state: "TX",
			stateName: stateNames.TX,
			notices: [
				"Texas Property Code §92.103 and §92.104 require refunding the security deposit, with a written list of any deductions, within 30 days after the tenant surrenders the premises and gives a written forwarding address.",
				"Texas Property Code Subchapter F (§92.251 onward) sets smoke alarm installation and testing duties.",
				"Texas Property Code §92.201 requires giving a tenant, within 7 days of a request (or in the lease beforehand), the name and address of the record title holder and of any off-site management company.",
				"Texas Property Code Subchapter D (§92.151 onward) sets required security devices, such as door viewers, keyless bolting devices and window latches.",
			],
			recommendedClauses: [
				"state-specific-disclosures",
				"late-fee",
				"owner-entry",
			],
		},
	} as Record<USState, LeaseTemplateStateRule>,
	federalNotices: [
		"The Fair Housing Act prohibits discrimination on the basis of race, color, religion, sex, familial status, national origin, or disability.",
		"Tenants with disabilities may request reasonable accommodations and modifications under the federal Fair Housing Act.",
	],
	glossary: {
		"Security Deposit":
			"Money held by the Owner to cover unpaid rent or damage beyond normal wear and tear.",
		"Grace Period":
			"The number of days after the due date during which rent can be paid without triggering a late fee.",
		Premises:
			"The rental property, including fixtures and any areas granted for the tenant’s exclusive use.",
		Default:
			"A violation of a lease obligation that may give rise to eviction or other remedies.",
		"Notice to Enter":
			"Advance notice required before the Owner may lawfully enter the rental unit.",
	},
};

function resolveToken(context: LeaseTemplateContext, token: string): string {
	const path = token.split(".");
	let current: unknown = context;
	for (const segment of path) {
		if (
			current &&
			typeof current === "object" &&
			Object.hasOwn(current as Record<string, unknown>, segment)
		) {
			current = (current as Record<string, unknown>)[segment];
		} else {
			return "";
		}
	}
	return current === null || current === undefined ? "" : String(current);
}

function interpolate(template: string, context: LeaseTemplateContext) {
	return template.replace(/\{\{([^}]+)\}\}/g, (_, expression: string) => {
		const token = expression.trim();
		if (token === "stateName") {
			return stateNames[context.propertyState] || context.propertyState;
		}
		return resolveToken(context, token);
	});
}

function buildClauseHtml(
	clause: LeaseTemplateClause,
	context: LeaseTemplateContext,
) {
	return `<article data-clause="${escapeHtml(clause.id)}" class="lease-clause"><h3>${escapeHtml(clause.title)}</h3>${interpolate(clause.body, context)}</article>`;
}

function renderSection(
	section: LeaseTemplateSection,
	selections: LeaseTemplateSelections,
	context: LeaseTemplateContext,
) {
	const included = section.clauses.filter((clause) => {
		if (
			clause.stateLimitation &&
			!clause.stateLimitation.includes(selections.state)
		) {
			return false;
		}
		if (
			clause.requiresOption === "includeStateDisclosures" &&
			!selections.includeStateDisclosures
		) {
			return false;
		}
		if (
			clause.requiresOption === "includeFederalDisclosures" &&
			!selections.includeFederalDisclosures
		) {
			return false;
		}
		return selections.selectedClauses.includes(clause.id);
	});

	if (!included.length) return "";

	const clausesHtml = included
		.map((clause) => buildClauseHtml(clause, context))
		.join("");

	return `<section id="${section.id}" class="lease-section">
	<header class="lease-section-header">
		<h2>${section.title}</h2>
		<p>${section.description}</p>
	</header>
	${clausesHtml}
</section>`;
}

function renderStateNotices(
	selections: LeaseTemplateSelections,
	schema: LeaseTemplateSchema,
) {
	if (!selections.includeStateDisclosures) return "";
	const rules = schema.stateRules[selections.state];
	if (!rules || !rules.notices.length) return "";
	const noticeItems = rules.notices
		.map((notice) => `<li>${notice}</li>`)
		.join("");
	return `<section class="lease-section">
	<header class="lease-section-header">
		<h2>State Notes</h2>
		<p>Notes on ${rules.stateName} rental law</p>
	</header>
	<ul class="legal-list">${noticeItems}</ul>
</section>`;
}

function renderFederalNotices(schema: LeaseTemplateSchema) {
	if (!schema.federalNotices.length) return "";
	const list = schema.federalNotices
		.map((notice) => `<li>${notice}</li>`)
		.join("");
	return `<section class="lease-section">
	<header class="lease-section-header">
		<h2>Federal Notices</h2>
		<p>Important federal disclosures that apply to residential leases</p>
	</header>
	<ul class="legal-list">${list}</ul>
</section>`;
}

export function renderLeaseHtmlBody(
	schema: LeaseTemplateSchema,
	selections: LeaseTemplateSelections,
	context: LeaseTemplateContext,
) {
	const sectionHtml = schema.sections
		.map((section) => renderSection(section, selections, context))
		.join("");

	const stateHtml = renderStateNotices(selections, schema);
	const federalHtml = selections.includeFederalDisclosures
		? renderFederalNotices(schema)
		: "";

	return `<div class="lease-document">
	<header class="lease-header">
		<h1>Residential Lease Agreement</h1>
		<p>
		This Agreement is made between <strong>${escapeHtml(context.ownerName)}</strong> ("Owner") and <strong>${escapeHtml(context.tenantNames)}</strong> ("Tenant") concerning the premises at <strong>${escapeHtml(context.propertyAddress)}</strong>.
		</p>
	</header>
	${sectionHtml}
	${stateHtml}
	${federalHtml}
</div>`;
}

export function getDefaultSelections(
	schema: LeaseTemplateSchema,
	state: USState,
): LeaseTemplateSelections {
	const selectedClauses = schema.sections.flatMap((section) =>
		section.clauses
			.filter((clause) => clause.defaultSelected)
			.map((clause) => clause.id),
	);

	return {
		state,
		selectedClauses,
		includeStateDisclosures: true,
		includeFederalDisclosures: true,
	};
}

export function createDefaultContext(
	overrides?: Partial<LeaseTemplateContext>,
): LeaseTemplateContext {
	const today = formatLocalYmd(new Date());
	const leasestartDateISO = overrides?.leasestart_dateISO ?? today;
	return {
		...DEFAULT_CONTEXT,
		...overrides,
		leasestart_dateISO: leasestartDateISO,
		formattedDateGenerated:
			overrides?.formattedDateGenerated ?? formatDate(today),
		rent_amountFormatted: formatCents(
			overrides?.rent_amountCents ?? DEFAULT_CONTEXT.rent_amountCents,
		),
		security_depositFormatted: formatCents(
			overrides?.security_depositCents ?? DEFAULT_CONTEXT.security_depositCents,
		),
		rentDueDayOrdinal: formatOrdinal(
			overrides?.rentDueDay ?? DEFAULT_CONTEXT.rentDueDay,
		),
		leasestart_dateFormatted: formatDate(leasestartDateISO),
		...(overrides?.leaseEndDateISO
			? { leaseEndDateFormatted: formatDate(overrides.leaseEndDateISO) }
			: {}),
		late_fee_amountFormatted: formatCents(
			overrides?.late_fee_amountCents ??
				DEFAULT_CONTEXT.late_fee_amountCents ??
				0,
		),
	};
}
