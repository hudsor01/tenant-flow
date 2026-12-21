/**
 * How an occupancy percentage is colour-coded, wherever one is (fix list
 * P2-6): 90% or more green, 75% up to 90% amber, under 75% red. The rate is
 * judged at one decimal, the precision it is printed at, so a badge reading
 * "90.0%" is never amber.
 */
export type OccupancyTone = "success" | "warning" | "danger";

const OCCUPANCY_GOOD_FROM = 90;
const OCCUPANCY_FAIR_FROM = 75;

export function occupancyTone(rate: number): OccupancyTone {
	const shown = Math.round(rate * 10) / 10;
	if (shown >= OCCUPANCY_GOOD_FROM) return "success";
	if (shown >= OCCUPANCY_FAIR_FROM) return "warning";
	return "danger";
}

/** A meter's fill for each tone (the AA `-text` shades, as the fills beside it). */
export const OCCUPANCY_FILL_CLASS: Record<OccupancyTone, string> = {
	success: "bg-success-text",
	warning: "bg-warning-text",
	danger: "bg-destructive-text",
};
