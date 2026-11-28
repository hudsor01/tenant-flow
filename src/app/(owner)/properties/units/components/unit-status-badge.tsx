import { AlertTriangle, Calendar, Home, Users } from "lucide-react";
import type { ComponentProps, ComponentType } from "react";
import { UNIT_STATUS_BADGE_VARIANT } from "#components/properties/property-units-table-config";
import { Badge } from "#components/ui/badge";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import type { UnitStatus } from "#types/core";

/**
 * Enhanced status configuration with icons and semantic meaning
 * Keys match DB enum values (lowercase)
 */
export const statusConfig: Record<
	UnitStatus,
	{
		variant: NonNullable<ComponentProps<typeof Badge>["variant"]>;
		label: string;
		icon: ComponentType<{ className?: string }>;
		priority: number;
	}
> = {
	occupied: {
		variant: UNIT_STATUS_BADGE_VARIANT.occupied,
		label: UNIT_STATUS_LABELS.occupied,
		icon: Users,
		priority: 1,
	},
	available: {
		variant: UNIT_STATUS_BADGE_VARIANT.available,
		label: UNIT_STATUS_LABELS.available,
		icon: Home,
		priority: 2,
	},
	maintenance: {
		variant: UNIT_STATUS_BADGE_VARIANT.maintenance,
		label: UNIT_STATUS_LABELS.maintenance,
		icon: AlertTriangle,
		priority: 4,
	},
	reserved: {
		variant: UNIT_STATUS_BADGE_VARIANT.reserved,
		label: UNIT_STATUS_LABELS.reserved,
		icon: Calendar,
		priority: 3,
	},
};

interface UnitStatusBadgeProps {
	status: UnitStatus;
	className?: string;
}

export function UnitStatusBadge({ status, className }: UnitStatusBadgeProps) {
	const config = statusConfig[status];
	const IconComponent = config.icon;

	return (
		<Badge variant={config.variant} className={className}>
			<IconComponent className="size-3" />
			{config.label}
		</Badge>
	);
}
