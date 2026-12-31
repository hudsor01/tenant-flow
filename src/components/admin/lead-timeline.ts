import type {
	AdminLead,
	LeadTouch,
} from "#hooks/api/query-keys/admin-lead-keys";
import { formatCurrency } from "#lib/utils/currency";

export interface TimelineEntry {
	at: string;
	label: string;
	detail: string | null;
}

/** What each recorded action (`src/lib/analytics/track.ts`) is called here. */
const EVENT_LABELS: Record<string, string> = {
	campaign_visit: "Visited from a campaign link",
	landing_left: "Left the page the link opened",
	cta_start_free: "Clicked Start free",
	signup_started: "Opened the sign-up form",
	signup_completed: "Completed the sign-up form",
	signup_email_typed: "Started typing their email",
	signup_password_typed: "Started typing a password",
	signup_refused: "Pressed sign up with something missing",
	signup_submitted: "Sent the sign-up form",
	signup_failed: "Sign-up failed",
	signup_closed: "Left the sign-up form",
	checkout_started: "Started checkout",
	checkout_completed: "Completed checkout",
	cta_contact: "Clicked Contact",
	compare_card_click: "Opened a comparison",
	resource_open: "Opened a guide",
	support_email_click: "Clicked the support email",
	faq_open: "Opened a question",
	resource_print: "Printed a guide",
	contact_submitted: "Sent the contact form",
	contact_failed: "Contact form failed to send",
	newsletter_subscribed: "Joined the newsletter",
	application_link_created: "Created an application link",
};

const STATUS_LABELS: Record<string, string> = {
	trialing: "On trial",
	active: "Subscribed",
	past_due: "Payment overdue",
	expired: "Trial expired",
	free: "On the Free plan",
	canceled: "Canceled",
};

export function leadStatusLabel(status: string | null): string {
	if (status === null) return "No status";
	return STATUS_LABELS[status] ?? status;
}

const PLAN_LABELS: Record<string, string> = {
	starter: "Starter",
	growth: "Growth",
	max: "Max",
};

export function leadPlanLabel(plan: string | null): string {
	if (plan === null) return "No plan";
	return PLAN_LABELS[plan] ?? plan;
}

/** A property plus a lease (66.8 D-05); rent tracking needs a lease. */
export function isActivated(lead: AdminLead): boolean {
	return (
		(lead.firstPropertyAt !== null && lead.firstLeaseAt !== null) ||
		lead.rentTracking
	);
}

export function leadPaidTotal(lead: AdminLead): number {
	return lead.payments.reduce((sum, payment) => sum + payment.amount, 0);
}

/** The tags a touch has, each with its name. */
export function touchLines(touch: LeadTouch): Array<[string, string]> {
	const lines: Array<[string, string | null]> = [
		["Campaign", touch.campaign],
		["Ad set", touch.adSet],
		["Ad", touch.ad],
		["Source", touch.source],
	];
	return lines.flatMap(([label, value]) =>
		value === null || value.trim() === "" ? [] : [[label, value]],
	);
}

const touchDetail = (touch: LeadTouch): string | null =>
	touchLines(touch)
		.map(([label, value]) => `${label}: ${value}`)
		.join(", ") || null;

/** Everything dated about an account, oldest first. */
export function leadTimeline(lead: AdminLead): TimelineEntry[] {
	const { firstTouch, lastTouch } = lead;
	const steps: Array<[string | null, string, string | null]> = [
		[
			firstTouch.at,
			"First arrived from a tagged link",
			touchDetail(firstTouch),
		],
		[
			lastTouch.at === firstTouch.at ? null : lastTouch.at,
			"Last arrived from a tagged link",
			touchDetail(lastTouch),
		],
		[lead.signedUpAt, "Signed up", null],
		[lead.emailConfirmedAt, "Confirmed their email", null],
		[lead.firstPropertyAt, "Added their first property", null],
		[lead.firstUnitAt, "Added their first unit", null],
		[lead.firstLeaseAt, "Added their first lease", null],
	];
	return [
		...steps.flatMap(([at, label, detail]) =>
			at === null ? [] : [{ at, label, detail }],
		),
		...lead.events.map((event) => ({
			at: event.at,
			label: EVENT_LABELS[event.name] ?? event.name,
			detail: event.path,
		})),
		...lead.payments.map((payment) => ({
			at: payment.at,
			label: `Paid ${formatCurrency(payment.amount)}`,
			detail: null,
		})),
	].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
