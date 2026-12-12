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
