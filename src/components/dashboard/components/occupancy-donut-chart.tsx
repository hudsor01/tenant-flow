"use client";

/**
 * Phase 4 OccupancyDonutChart (CHART-02) — Recharts donut with center label
 * over `Occupied` and a real `<ul><li>` legend below (colorblind-friendly per
 * 04-CONTEXT.md D-03). The shape-matching loading skeleton lives in
 * `./occupancy-donut-chart-skeleton.tsx` (extracted per 04-UI-SPEC § 7.5 so
 * the dashboard chunk doesn't pull Recharts when only rendering placeholders).
 *
 * The donut surfaces a single primary signal (occupancy percent) so it
 * intentionally omits `<ChartTooltip>` (04-UI-SPEC § 3.6) — the center label
 * + legend already enumerate every wedge value.
 *
 * `units.total === 0` triggers the empty branch (04-CONTEXT.md D-03 + D-08 —
 * no fabricated `0%` donut for zero-unit owners; same honesty rule as
 * Phase 1 D-09 / POLISH-11). Wedge colors follow the unit status badge
 * (`UNIT_STATUS_BADGE_VARIANT`: occupied `success`, available `info`):
 * `var(--color-success-text)` occupied and `var(--color-info-text)` vacant,
 * each an AA text token, so 3:1 or more on the card in both themes (WCAG
 * 1.4.11; chart-2 read 2.25:1 on the light card, 66.2-39 VD-53). The vacant
 * wedge read `--color-primary-text` until the 2026-12-12 dashboard audit, the
 * brand blue, not the badge's info blue it claimed to follow.
 * Entrance animation gates on `useReducedMotion()` (Phase 3 canonical hook).
 *
 * Per-chart inline `donutConfig` per 04-UI-SPEC § 16 — the shared
 * `chartConfig` from `dashboard-types.ts` is NOT imported (legacy bag, dropped
 * in this PR).
 */

import { Label, Pie, PieChart } from "recharts";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import { useReducedMotion } from "#hooks/use-reduced-motion";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import { formatCount } from "#lib/formatters/count";

interface OccupancyDonutChartProps {
	units: { occupied: number; vacant: number; total: number };
}

// Per-chart inline config (04-UI-SPEC § 16). `ChartContainer` turns each
// `color` into a `--color-<key>` variable on its wrapper. The wedges below take
// their fill straight from `pieData` (`var(--color-success-text)` occupied,
// `var(--color-info-text)` vacant, SVG fill values rather than classes), and
// the legend swatches use the `bg-success-text` / `bg-info-text` utilities,
// which resolve to the same tokens. The two wedges sit close in luminance
// (1.34:1 light), so each is outlined in the card color to keep the boundary
// visible.
const donutConfig = {
	occupied: {
		label: UNIT_STATUS_LABELS.occupied,
		color: "var(--color-success-text)",
	},
	vacant: {
		label: UNIT_STATUS_LABELS.available,
		color: "var(--color-info-text)",
	},
} as const satisfies ChartConfig;

export function OccupancyDonutChart({ units }: OccupancyDonutChartProps) {
	const reducedMotion = useReducedMotion();
	const isEmpty = units.total === 0;

	if (isEmpty) {
		return (
			<Card className="@4xl/dashboard:col-span-1">
				<CardHeader>
					<CardTitle>Occupancy</CardTitle>
					<CardDescription>Across all units</CardDescription>
				</CardHeader>
				<CardContent className="flex h-60 flex-col items-center justify-center gap-2 text-center">
					<p className="mb-0 text-base font-semibold text-foreground">
						No units yet
					</p>
					<p className="mb-0 text-sm text-muted-foreground">
						Add a property to see occupancy
					</p>
				</CardContent>
			</Card>
		);
	}

	const occupancyPercent = Math.round((units.occupied / units.total) * 100);
	const ariaLabel = `Occupancy donut: ${occupancyPercent} percent occupied (${units.occupied} of ${formatCount(units.total, "unit")})`;
	// Only the wedges with units: a zero wedge and the card-color outline drew
	// a white seam across a 100% (or 0%) ring at three o'clock, the one full
	// wedge's start and end edges meeting there (dashboard visual QA
	// 2026-12-13). The outline separates two wedges; a ring of one has none.
	const pieData = [
		{
			name: UNIT_STATUS_LABELS.occupied,
			value: units.occupied,
			fill: "var(--color-success-text)",
		},
		{
			name: UNIT_STATUS_LABELS.available,
			value: units.vacant,
			fill: "var(--color-info-text)",
		},
	].filter((wedge) => wedge.value > 0);
	const wedgeOutline = pieData.length > 1 ? 2 : 0;

	return (
		<Card className="@4xl/dashboard:col-span-1">
			<CardHeader>
				<CardTitle>Occupancy</CardTitle>
				<CardDescription>Across all units</CardDescription>
			</CardHeader>
			<CardContent>
				<div role="img" aria-label={ariaLabel} className="h-45 w-full">
					<ChartContainer
						config={donutConfig}
						className="aspect-auto! h-full w-full"
					>
						<PieChart>
							<Pie
								data={pieData}
								dataKey="value"
								nameKey="name"
								innerRadius={50}
								outerRadius={80}
								stroke="var(--color-card)"
								strokeWidth={wedgeOutline}
								isAnimationActive={!reducedMotion}
								animationDuration={800}
								animationEasing="ease-out"
							>
								<Label
									content={({ viewBox }) => {
										if (viewBox && "cx" in viewBox && "cy" in viewBox) {
											return (
												<text
													x={viewBox.cx}
													y={viewBox.cy}
													textAnchor="middle"
													dominantBaseline="middle"
												>
													<tspan
														x={viewBox.cx}
														dy="-0.4em"
														className="fill-foreground text-stat font-bold tabular-nums"
													>
														{occupancyPercent}%
													</tspan>
													<tspan
														x={viewBox.cx}
														dy="1.6em"
														className="fill-muted-foreground text-sm"
													>
														Occupied
													</tspan>
												</text>
											);
										}
										return null;
									}}
								/>
							</Pie>
						</PieChart>
					</ChartContainer>
				</div>
				<ul className="mt-4 mb-0 pl-0 [&>li]:mb-0 flex items-center justify-center gap-6 text-sm">
					<li className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="inline-block size-2.5 rounded-full bg-success-text"
						/>
						<span className="text-muted-foreground">
							{UNIT_STATUS_LABELS.occupied}
						</span>
						<span className="font-semibold tabular-nums text-foreground">
							{units.occupied}
						</span>
					</li>
					<li className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="inline-block size-2.5 rounded-full bg-info-text"
						/>
						<span className="text-muted-foreground">
							{UNIT_STATUS_LABELS.available}
						</span>
						<span className="font-semibold tabular-nums text-foreground">
							{units.vacant}
						</span>
					</li>
				</ul>
			</CardContent>
		</Card>
	);
}
