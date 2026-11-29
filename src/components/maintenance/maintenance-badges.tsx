import { Clock } from "lucide-react";
import {
	maintenanceAging,
	PRIORITY_CONFIG,
	STATUS_CONFIG,
} from "#components/maintenance/detail/maintenance-utils";
import { Badge } from "#components/ui/badge";
import {
	maintenancePrioritySchema,
	maintenanceStatusSchema,
} from "#lib/validation/maintenance";

/**
 * The maintenance chips the request table and the kanban card draw, through
 * Badge variants from STATUS_CONFIG / PRIORITY_CONFIG (QA 2026-11-28 C-09):
 * each surface used to hand-roll its own tints and radius. A value outside
 * the known set renders as written on the neutral variant.
 */
export function MaintenanceStatusBadge({ status }: { status: string }) {
	const parsed = maintenanceStatusSchema.safeParse(status);
	if (!parsed.success) return <Badge variant="secondary">{status}</Badge>;
	const config = STATUS_CONFIG[parsed.data];
	return <Badge variant={config.variant}>{config.label}</Badge>;
}

export function MaintenancePriorityBadge({
	priority,
}: {
	priority: string | null | undefined;
}) {
	const parsed = maintenancePrioritySchema.safeParse(priority?.toLowerCase());
	if (!parsed.success)
		return <Badge variant="secondary">{priority ?? "Low"}</Badge>;
	const config = PRIORITY_CONFIG[parsed.data];
	return <Badge variant={config.variant}>{config.label}</Badge>;
}

export function MaintenanceAgingBadge({
	createdAt,
}: {
	createdAt: string | null | undefined;
}) {
	const aging = maintenanceAging(createdAt);
	return (
		<Badge variant={aging.variant}>
			<Clock aria-hidden="true" />
			{aging.label}
		</Badge>
	);
}
