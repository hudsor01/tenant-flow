/**
 * The maintenance email's request body and what the email says. Plain text;
 * send-maintenance-email escapes it and puts it in the branded layout.
 *
 * A dependency-free leaf (no import, no runtime global), so
 * `__tests__/send-maintenance-email.test.ts` runs it. Do not add an import.
 */

/** Labels as SQL `maintenance_status_label()` and the in-app alert write them. */
const STATUS_LABELS: Readonly<Record<string, string>> = {
	open: "Open",
	assigned: "Assigned",
	in_progress: "In Progress",
	needs_reassignment: "Needs Reassignment",
	on_hold: "On Hold",
	completed: "Completed",
	cancelled: "Cancelled",
};

const PRIORITY_LABELS: Readonly<Record<string, string>> = {
	low: "Low",
	normal: "Normal",
	medium: "Medium",
	high: "High",
	urgent: "Urgent",
};

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the database trigger posts for one new request or status change. */
export interface MaintenanceEvent {
	requestId: string;
	event: "created" | "status_changed";
	/** The status the change set, which the row may have left since. */
	status: string;
	/** When it changed, in epoch milliseconds: one email per change. */
	changedAtMs: number;
}

/** The trigger's body, or null when it is not one. */
export function parseMaintenanceEvent(body: unknown): MaintenanceEvent | null {
	if (typeof body !== "object" || body === null) return null;
	const { request_id, event, status, changed_at }: Record<string, unknown> = {
		...body,
	};
	if (typeof request_id !== "string" || !UUID_RE.test(request_id)) return null;
	if (event !== "created" && event !== "status_changed") return null;
	if (typeof status !== "string" || !Object.hasOwn(STATUS_LABELS, status)) {
		return null;
	}
	const changedAtMs =
		typeof changed_at === "string" ? Date.parse(changed_at) : Number.NaN;
	if (!Number.isFinite(changedAtMs)) return null;
	return { requestId: request_id, event, status, changedAtMs };
}

export interface MaintenanceEmailCopy {
	subject: string;
	heading: string;
	/** What happened, and where. */
	sentence: string;
	/** The request's own description, quoted; null when there is none. */
	description: string | null;
	priority: string;
	ctaLabel: string;
	note: string;
}

export function maintenanceEmailCopy(
	change: Pick<MaintenanceEvent, "event" | "status">,
	request: {
		title: string;
		description: string | null;
		priority: string;
		propertyName: string | null;
		unitNumber: string | null;
	},
): MaintenanceEmailCopy {
	const place = [
		request.propertyName?.trim(),
		request.unitNumber?.trim() ? `Unit ${request.unitNumber.trim()}` : null,
	]
		.filter(Boolean)
		.join(", ");
	const title = request.title.trim();
	const at = place ? ` at ${place}` : "";
	const status = STATUS_LABELS[change.status] ?? change.status;
	const created = change.event === "created";
	return {
		subject: created
			? `New maintenance request: ${title}`
			: `Maintenance ${status}: ${title}`,
		heading: created ? "New maintenance request" : "Maintenance status changed",
		sentence: created
			? `"${title}" was added${at}.`
			: `"${title}"${at} is now ${status}.`,
		// A status change is about the status: the description went out with the
		// first email.
		description: created ? request.description?.trim() || null : null,
		priority: PRIORITY_LABELS[request.priority] ?? request.priority,
		ctaLabel: "View request",
		note: "You get this email because Maintenance Requests are on in Settings > Notifications. Turning them off there keeps the in-app alert.",
	};
}
