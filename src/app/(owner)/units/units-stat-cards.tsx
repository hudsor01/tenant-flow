import { DoorOpen, Home, Users, Wrench } from "lucide-react";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import type { UnitStats } from "#types/stats";

interface UnitsStatCardsProps {
	stats: Pick<
		UnitStats,
		"total" | "occupied" | "vacant" | "maintenance" | "occupancyRate"
	>;
}

/**
 * The units page's figures (QA 2026-11-29 F20), on the Stat primitive as the
 * leases and tenants rows are. The old Unit Management tiles were a third
 * style: a coloured dot per tile and the maintenance count's line in red
 * ("Needs attention"). The figures and their lines stay neutral; the icon
 * carries the status colour, as on the other rows.
 */
export function UnitsStatCards({ stats }: UnitsStatCardsProps) {
	const cards = [
		{
			label: "Total Units",
			value: stats.total,
			description: "Across all properties",
			icon: Home,
			color: "primary",
		},
		{
			label: UNIT_STATUS_LABELS.occupied,
			value: stats.occupied,
			description: `${stats.occupancyRate}% occupancy`,
			icon: Users,
			color: "success",
		},
		{
			label: UNIT_STATUS_LABELS.available,
			value: stats.vacant,
			description: "Ready to lease",
			icon: DoorOpen,
			color: "primary",
		},
		{
			label: UNIT_STATUS_LABELS.maintenance,
			value: stats.maintenance,
			description: "Not ready to lease",
			icon: Wrench,
			color: "warning",
		},
	] as const;

	// Each wrapper fills its grid cell and each tile its wrapper, rows held to
	// the top. The columns step on the row's own width, never the viewport's
	// (the rail changes it): one column until two tiles are 10rem wide, four
	// from where four are (66.2-39 fix round 4, Part 8c), as the leases row.
	return (
		<div className="@container/unit-stats">
			<div className="grid grid-cols-1 @min-[21rem]/unit-stats:grid-cols-2 @min-[42.5rem]/unit-stats:grid-cols-4 gap-4">
				{cards.map((card) => (
					<div key={card.label} className="h-full">
						<Stat className="h-full content-start">
							<StatLabel>{card.label}</StatLabel>
							<StatIndicator variant="icon" color={card.color}>
								<card.icon />
							</StatIndicator>
							<StatValue>{card.value}</StatValue>
							<StatDescription>{card.description}</StatDescription>
						</Stat>
					</div>
				))}
			</div>
		</div>
	);
}
