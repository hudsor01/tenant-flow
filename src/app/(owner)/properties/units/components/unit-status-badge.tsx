import { AlertTriangle, Calendar, Home, Users } from "lucide-react";
import type { ComponentType } from "react";
import { Badge } from "#components/ui/badge";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import { cn } from "#lib/utils";
import type { UnitStatus } from "#types/core";

/**
 * Enhanced status configuration with icons and semantic meaning
 * Keys match DB enum values (lowercase)
 */
export const statusConfig: Record<
	UnitStatus,
	{
		variant: "default" | "secondary" | "destructive" | "outline";
		label: string;
		icon: ComponentType<{ className?: string }>;
		className: string;
		priority: number;
	}
> = {
	occupied: {
		variant: "default",
		label: UNIT_STATUS_LABELS.occupied,
		icon: Users,
		className:
			"bg-accent/10 text-success-text border-accent/20 dark:bg-accent/20 dark:border-accent/80",
		priority: 1,
	},
	available: {
		variant: "secondary",
		label: UNIT_STATUS_LABELS.available,
		icon: Home,
		className:
			"bg-primary/10 text-primary-text border-primary/20 dark:bg-primary/20 dark:border-primary/80",
		priority: 2,
	},
	maintenance: {
		variant: "destructive",
		label: UNIT_STATUS_LABELS.maintenance,
		icon: AlertTriangle,
		className:
			"bg-destructive/10 text-destructive-text border-destructive/20 dark:bg-destructive/20 dark:border-destructive/80",
		priority: 4,
	},
	reserved: {
		variant: "outline",
		label: UNIT_STATUS_LABELS.reserved,
		icon: Calendar,
		className:
			"bg-muted text-muted-foreground border-border dark:bg-muted/20 dark:border-muted/80",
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
		<Badge
			variant={config.variant}
			className={cn(
				"flex items-center gap-1.5 px-3 py-1 font-medium text-xs rounded-full border",
				config.className,
				className,
			)}
		>
			<IconComponent className="size-3" />
			{config.label}
		</Badge>
	);
}
