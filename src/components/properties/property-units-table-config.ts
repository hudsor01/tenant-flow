import { Home, User, Wrench } from "lucide-react";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import { formatCurrency } from "#lib/utils/currency";
import type { UnitStatus } from "#types/core";

// Status badge configuration matching spec
export const statusConfig: Record<
	UnitStatus,
	{ label: string; className: string; icon: typeof Home }
> = {
	occupied: {
		label: UNIT_STATUS_LABELS.occupied,
		className: "bg-info/10 text-info-text",
		icon: User,
	},
	available: {
		label: UNIT_STATUS_LABELS.available,
		className: "bg-success/10 text-success-text",
		icon: Home,
	},
	maintenance: {
		label: UNIT_STATUS_LABELS.maintenance,
		className: "bg-warning/10 text-warning-text",
		icon: Wrench,
	},
	reserved: {
		label: UNIT_STATUS_LABELS.reserved,
		className: "bg-primary/10 text-primary-text",
		icon: Home,
	},
};

export function formatUnitCurrency(amount: number): string {
	return formatCurrency(amount, {
		minimumFractionDigits: 0,
		maximumFractionDigits: 0,
	});
}
