import { Home, User, Wrench } from "lucide-react";
import type { ComponentProps } from "react";
import type { Badge } from "#components/ui/badge";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import { formatCurrency } from "#lib/utils/currency";
import type { UnitStatus } from "#types/core";

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>["variant"]>;

/**
 * The one Badge variant per unit status (QA 2026-11-28 C-09), read by the
 * units table, the property page's unit table and card: they painted the same
 * status in different colors (occupied green on one, blue on the other).
 */
export const UNIT_STATUS_BADGE_VARIANT: Record<UnitStatus, BadgeVariant> = {
	occupied: "success",
	available: "info",
	maintenance: "warning",
	reserved: "secondary",
};

// Status badge configuration matching spec
export const statusConfig: Record<
	UnitStatus,
	{ label: string; variant: BadgeVariant; icon: typeof Home }
> = {
	occupied: {
		label: UNIT_STATUS_LABELS.occupied,
		variant: UNIT_STATUS_BADGE_VARIANT.occupied,
		icon: User,
	},
	available: {
		label: UNIT_STATUS_LABELS.available,
		variant: UNIT_STATUS_BADGE_VARIANT.available,
		icon: Home,
	},
	maintenance: {
		label: UNIT_STATUS_LABELS.maintenance,
		variant: UNIT_STATUS_BADGE_VARIANT.maintenance,
		icon: Wrench,
	},
	reserved: {
		label: UNIT_STATUS_LABELS.reserved,
		variant: UNIT_STATUS_BADGE_VARIANT.reserved,
		icon: Home,
	},
};

export function formatUnitCurrency(amount: number): string {
	return formatCurrency(amount, {
		minimumFractionDigits: 0,
		maximumFractionDigits: 0,
	});
}
