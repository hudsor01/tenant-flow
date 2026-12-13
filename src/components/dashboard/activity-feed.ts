import type { ActivityItem } from "#types/activity";

/**
 * The feed as the card lists it: a lease's "Lease created" row is dropped
 * when a newer row for the same lease is in the feed ("Lease activated",
 * "Lease terminated", ...), which already names that lease. The feed arrives
 * newest first (get_dashboard_data_v2), so a newer row is an earlier one.
 * Every other row is kept, in order.
 */
export function collapseActivity(
	items: readonly ActivityItem[],
): ActivityItem[] {
	const leasesWithNewerRow = new Set<string>();
	const rows: ActivityItem[] = [];
	for (const item of items) {
		const isLeaseCreation =
			item.entityType === "lease" && item.action === "Lease created";
		if (isLeaseCreation && leasesWithNewerRow.has(item.entityId)) continue;
		if (item.entityType === "lease") leasesWithNewerRow.add(item.entityId);
		rows.push(item);
	}
	return rows;
}

/**
 * Where an activity row leads: the record it names (dashboard audit
 * 2026-12-12 reversed ACT-02's link-less rows, by the owner's decision). A
 * document has no page of its own, so its row opens the document vault. An
 * entity type with no page, or a row with no entity id, has no link.
 */
export function activityHref(item: ActivityItem): string | null {
	// A deleted record has no page to open (dashboard audit S12).
	if (!item.entityId || item.entityDeleted) return null;
	const id = encodeURIComponent(item.entityId);
	switch (item.entityType) {
		case "property":
			return `/properties/${id}`;
		case "lease":
			return `/leases/${id}`;
		case "maintenance":
		case "maintenance_request":
			return `/maintenance/${id}`;
		case "tenant":
			return `/tenants/${id}`;
		case "document":
			return "/documents/vault";
		default:
			return null;
	}
}
