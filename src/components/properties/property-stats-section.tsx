import { Building2, DollarSign, Home, Users } from "lucide-react";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import { formatCurrency, formatWholeDollars } from "#lib/utils/currency";
import type { PropertiesSummary } from "./types";

interface PropertyStatsSectionProps {
	summary: PropertiesSummary;
}

export function PropertyStatsSection({ summary }: PropertyStatsSectionProps) {
	return (
		<section className="@container/property-stats mb-8">
			<div className="flex items-center justify-between mb-4">
				<h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
					Overview
				</h2>
			</div>
			{/* The tiles are the Stat primitive (QA 2026-11-28 S-03): its 32px
			    typography-stat figure, the one every other stat row draws, where
			    these tiles drew text-2xl (24px). The indicator sits beside the
			    label, so a figure has the tile's whole width, and the columns step
			    on the row's own width (the rail changes it), never the viewport's:
			    one column until a tile holds $1,234,567.00 in two, four from where
			    it does in four (66.2-39 fix round 4, Part 8c, VD-171). Measured in
			    Chrome with the compiled tiles: a 31rem row in two columns, a
			    62.5rem row in four. */}
			<div className="grid grid-cols-1 @min-[31rem]/property-stats:grid-cols-2 @min-[62.5rem]/property-stats:grid-cols-4 gap-4">
				<Stat>
					<StatLabel>Properties</StatLabel>
					<StatIndicator variant="icon" color="primary">
						<Building2 />
					</StatIndicator>
					<StatValue>{summary.totalProperties}</StatValue>
				</Stat>

				<Stat>
					<StatLabel>Occupancy</StatLabel>
					<StatIndicator variant="icon" color="primary">
						<Users />
					</StatIndicator>
					<StatValue>{summary.overallOccupancyRate}%</StatValue>
				</Stat>

				{/* Vacant units (units.status available, C-06) */}
				<Stat>
					<StatLabel>{UNIT_STATUS_LABELS.available}</StatLabel>
					<StatIndicator variant="icon" color="primary">
						<Home />
					</StatIndicator>
					<StatValue>{summary.availableUnits}</StatValue>
				</Stat>

				{/* The occupied units' rent as listed on each unit, monthly: no lease
				    is read here, so it is neither scheduled nor received rent. */}
				<Stat>
					<StatLabel>Occupied Rent</StatLabel>
					<StatIndicator variant="icon" color="success">
						<DollarSign />
					</StatIndicator>
					<StatValue>
						{formatWholeDollars(summary.totalMonthlyRevenue)}
					</StatValue>
					{/* The average is per OCCUPIED unit, the units whose rent the
					    figure sums (P1-3): dividing by every unit counted the vacant
					    ones. No occupied unit, no average. */}
					{summary.occupiedUnits > 0 && (
						<StatDescription>
							{formatCurrency(
								summary.totalMonthlyRevenue / summary.occupiedUnits,
							)}
							/occupied unit avg
						</StatDescription>
					)}
				</Stat>
			</div>
		</section>
	);
}
