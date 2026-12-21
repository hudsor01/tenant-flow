import { Building2, DollarSign, Home, TrendingUp } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { BorderBeam } from "#components/ui/border-beam";
import { NumberTicker } from "#components/ui/number-ticker";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatTrend,
	StatValue,
} from "#components/ui/stat";
import { formatDateWindow } from "#lib/formatters/date";
import { formatNumber } from "#lib/utils/currency";
import type { PropertyPerformanceSummary } from "#types/analytics";

interface PerformanceStatCardsProps {
	metrics: PropertyPerformanceSummary;
}

export function PerformanceStatCards({ metrics }: PerformanceStatCardsProps) {
	// Each wrapper fills its grid cell and each tile its wrapper, rows held to
	// the top; every label keeps two lines' height until the row is 56rem
	// wide, so the figures in a row share a line whichever labels wrap
	// (66.2-39 part Q). The release keys on the grid's width: with the rail
	// expanded, "Average occupancy" (122.19px) and its neighbours wrap beside
	// one-line "Rent received" from 1056 to 1200px, where a release at lg put
	// the figures 20px apart (fix round 4, K1). Four columns fit the longest
	// label from 54.1rem. The columns step on the row's width too (Part 8c):
	// one until two tiles hold its longest figure, $1,234,567.00 (rent received
	// comes from ledger receipts, so it shows cents: QA 2026-11-28 D-01 / D13),
	// four from where four do. Measured in Chrome with the compiled tiles, that
	// figure needs a 33rem row in two columns and a 67rem row in four.
	return (
		<div className="@container/performance-stats mb-8">
			<div className="grid grid-cols-1 @min-[33rem]/performance-stats:grid-cols-2 @min-[67rem]/performance-stats:grid-cols-4 gap-4">
				<BlurFade delay={0.2} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<BorderBeam
							size={100}
							duration={10}
							colorFrom="var(--color-primary)"
							colorTo="oklch(from var(--color-primary) l c h / 0.3)"
						/>
						<StatLabel className="min-h-10 @4xl/performance-stats:min-h-0">
							Total properties
						</StatLabel>
						<StatValue className="flex items-baseline">
							<NumberTicker value={metrics.totalProperties} duration={1500} />
						</StatValue>
						<StatIndicator variant="icon" color="primary">
							<Building2 />
						</StatIndicator>
						<StatDescription>Tracked in workspace</StatDescription>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.3} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<BorderBeam
							size={100}
							duration={12}
							colorFrom="var(--color-success)"
							colorTo="oklch(from var(--color-success) l c h / 0.3)"
						/>
						<StatLabel className="min-h-10 @4xl/performance-stats:min-h-0">
							Average occupancy
						</StatLabel>
						<StatValue className="flex items-baseline gap-0.5 text-success-text">
							<NumberTicker
								value={metrics.averageOccupancy}
								duration={1500}
								decimalPlaces={1}
							/>
							<span className="text-lg">%</span>
						</StatValue>
						<StatIndicator variant="icon" color="success">
							<TrendingUp />
						</StatIndicator>
						<StatTrend trend="neutral">
							<span className="text-muted-foreground">
								{formatNumber(metrics.occupiedUnits)} of{" "}
								{formatNumber(metrics.totalUnits)} occupied
							</span>
						</StatTrend>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.4} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<StatLabel className="min-h-10 @4xl/performance-stats:min-h-0">
							Highest occupancy
						</StatLabel>
						<StatValue className="flex items-baseline text-base font-semibold truncate">
							{metrics.bestPerformer ?? "—"}
						</StatValue>
						<StatIndicator variant="icon" color="info">
							<Home />
						</StatIndicator>
						{/* Named for its ranking (fix list P1-7): bestPerformerName
						    ranks by occupancy alone, rent received only breaking a
						    tie, so it never claimed the best return. */}
						<StatDescription>Rent received breaks a tie</StatDescription>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.5} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<StatLabel className="min-h-10 @4xl/performance-stats:min-h-0">
							Rent received
						</StatLabel>
						{metrics.rentReceived === null ? (
							<StatValue className="flex items-baseline text-base font-semibold text-muted-foreground">
								Unavailable
							</StatValue>
						) : (
							<StatValue className="flex items-baseline gap-0.5">
								<NumberTicker
									value={metrics.rentReceived}
									duration={1500}
									decimalPlaces={2}
									currency
									symbolClassName="text-lg mr-0.5"
								/>
							</StatValue>
						)}
						<StatIndicator variant="icon" color="success">
							<DollarSign />
						</StatIndicator>
						<StatDescription>
							{metrics.rentReceivedWindow
								? formatDateWindow(metrics.rentReceivedWindow)
								: metrics.rentReceived === null
									? "Ledger totals pending"
									: "Last 30 days"}
						</StatDescription>
					</Stat>
				</BlurFade>
			</div>
		</div>
	);
}
