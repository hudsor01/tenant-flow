import { Building2, DollarSign, Users, Wrench } from "lucide-react";
import { MetricTrendChip } from "#components/dashboard/components/trend-chip";
import { BlurFade } from "#components/ui/blur-fade";
import { BorderBeam } from "#components/ui/border-beam";
import { NumberTicker } from "#components/ui/number-ticker";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import type { MetricTrend } from "#types/analytics";

/**
 * The overview's four headline figures. Occupancy, scheduled rent and open
 * maintenance carry the dashboard KPI tiles' own trends (get_dashboard_data_v2's
 * `metricTrends`, over the window each states, 20261110123118) through the
 * dashboard's own chip, so the two surfaces word a change alike (FIX-03):
 * occupancy in percentage points, the others in percent (a rise in open
 * maintenance in the warning colour), "Unchanged vs. 30 days ago" for a
 * change that rounds to zero. Before that migration
 * the server states no window, so the chip says the change is unavailable.
 */
interface AnalyticsStatCardsProps {
	occupancyRate: number;
	/** Occupied units (get_dashboard_data_v2's `stats.units.occupied`). */
	occupiedUnits: number;
	monthlyRevenue: number;
	/** Scheduled rent less expenses over scheduled rent (get_financial_overview). */
	scheduledMargin: number;
	openMaintenance: number;
	/**
	 * get_dashboard_data_v2's open-maintenance trend: the requests open now
	 * against those open on its window's first day (30 days ago). Undefined
	 * while the payload loads, null when the payload carries none.
	 */
	maintenanceTrend: MetricTrend | null | undefined;
	/**
	 * The dashboard occupancy tile's trend (`metricTrends.occupancyRate`), in
	 * percentage points (FIX-03). Undefined while the payload loads, null when
	 * the payload carries none.
	 */
	occupancyTrend: MetricTrend | null | undefined;
	/**
	 * The dashboard scheduled-rent tile's trend (`metricTrends.monthlyRevenue`),
	 * in percent (FIX-03). Undefined while the payload loads, null when the
	 * payload carries none.
	 */
	revenueTrend: MetricTrend | null | undefined;
}

export function AnalyticsStatCards({
	occupancyRate,
	occupiedUnits,
	monthlyRevenue,
	scheduledMargin,
	openMaintenance,
	maintenanceTrend,
	occupancyTrend,
	revenueTrend,
}: AnalyticsStatCardsProps) {
	return (
		// Every label keeps two lines' height until the row is 56rem wide, so
		// the figures in a row share a line whichever labels wrap (66.2-39 part
		// Q, VD-117). The release keys on the grid's width: with the rail
		// expanded, "Open Maintenance" (117.56px) wraps beside one-line labels
		// from 1088 to 1176px, where a release at lg put its figure 20px lower
		// (fix round 4, K1). Four columns fit the longest label from 53rem. The
		// columns step on the row's width too (Part 8c): one until two tiles hold
		// $1,234,567 (its longest figure), four from where four do.
		<div className="@container/analytics-stats mb-8">
			<div className="grid grid-cols-1 @min-[27rem]/analytics-stats:grid-cols-2 @min-[54.5rem]/analytics-stats:grid-cols-4 gap-4">
				<BlurFade delay={0.2} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<BorderBeam
							size={100}
							duration={10}
							colorFrom="var(--color-primary)"
							colorTo="oklch(from var(--color-primary) l c h / 0.3)"
						/>
						<StatLabel className="min-h-10 @4xl/analytics-stats:min-h-0">
							Occupancy Rate
						</StatLabel>
						<StatValue className="flex items-baseline gap-0.5">
							<NumberTicker
								value={occupancyRate}
								duration={1500}
								decimalPlaces={1}
							/>
							<span className="text-lg">%</span>
						</StatValue>
						<StatIndicator variant="icon" color="primary">
							<Building2 />
						</StatIndicator>
						<MetricTrendChip
							trend={occupancyTrend}
							unit="points"
							noPriorText=""
						/>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.3} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<StatLabel className="min-h-10 @4xl/analytics-stats:min-h-0">
							Occupied Units
						</StatLabel>
						<StatValue className="flex items-baseline">
							<NumberTicker value={occupiedUnits} duration={1500} />
						</StatValue>
						<StatIndicator variant="icon" color="success">
							<Users />
						</StatIndicator>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.4} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<BorderBeam
							size={100}
							duration={12}
							colorFrom="var(--color-success)"
							colorTo="oklch(from var(--color-success) l c h / 0.3)"
						/>
						<StatLabel className="min-h-10 @4xl/analytics-stats:min-h-0">
							Scheduled Rent
						</StatLabel>
						<StatValue className="flex items-baseline gap-0.5 text-success-text">
							<NumberTicker
								value={monthlyRevenue}
								duration={1500}
								currency
								symbolClassName="text-lg mr-0.5"
							/>
						</StatValue>
						<StatIndicator variant="icon" color="success">
							<DollarSign />
						</StatIndicator>
						<MetricTrendChip
							trend={revenueTrend}
							unit="percent"
							noPriorText="No rent scheduled"
						/>
						{scheduledMargin > 0 && (
							<StatDescription>
								{scheduledMargin.toFixed(1)}% scheduled margin
							</StatDescription>
						)}
					</Stat>
				</BlurFade>

				<BlurFade delay={0.5} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						{openMaintenance > 3 && (
							<BorderBeam
								size={80}
								duration={6}
								colorFrom="var(--color-warning)"
								colorTo="oklch(from var(--color-warning) l c h / 0.3)"
							/>
						)}
						<StatLabel className="min-h-10 @4xl/analytics-stats:min-h-0">
							Open Maintenance
						</StatLabel>
						<StatValue className="flex items-baseline text-warning-text">
							<NumberTicker value={openMaintenance} duration={1000} />
						</StatValue>
						<StatIndicator variant="icon" color="warning">
							<Wrench />
						</StatIndicator>
						<MetricTrendChip
							trend={maintenanceTrend}
							unit="percent"
							noPriorText="None open"
							higherIsWorse
						/>
					</Stat>
				</BlurFade>
			</div>
		</div>
	);
}
