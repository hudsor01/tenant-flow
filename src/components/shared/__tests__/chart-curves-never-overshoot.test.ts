/**
 * No line or area chart draws a curve above its highest value or below its
 * lowest (fix list P2-1).
 *
 * The Analytics Overview and Financial charts drew their months with the
 * natural spline, which overshoots the points it joins: two equal months of
 * $9,600 drew a hump near $10K, and flat stretches dipped. Every series is
 * `type="monotone"` now, as the Dashboard's chart always was.
 *
 * Two checks:
 * - the curve: recharts draws `type="monotone"` on a horizontal chart with
 *   d3-shape's curveMonotoneX (recharts/es6/shape/Curve.js, getCurveFactory,
 *   which imports it from victory-vendor/d3-shape, as this file does). Its
 *   path is sampled along every segment and held inside the data's range;
 *   the natural spline over the same months is shown to leave it, so the
 *   sampling can fail.
 * - the charts: every `<Area>` and `<Line>` of every production file that
 *   imports recharts states a curve type that cannot overshoot. A series
 *   with no `type` is recharts' straight "linear", which cannot either, but
 *   a series is asked to say so.
 *
 * The unit project aliases `recharts` to a mock with no geometry, so the
 * charts are read as source and the curve is computed apart from them.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type CurveFactory,
	curveLinear,
	curveMonotoneX,
	curveNatural,
	curveStepAfter,
	line,
} from "victory-vendor/d3-shape";
import { describe, expect, it } from "vitest";

/** The highest and lowest value a curve reaches over `values`, sampled. */
function curveRange(
	values: readonly number[],
	curve: CurveFactory,
): { max: number; min: number } {
	const path =
		line<number>()
			.x((_, index) => index * 100)
			.y((value) => value)
			.curve(curve)(values as number[]) ?? "";
	const commands = [...path.matchAll(/([MLCHV])([^MLCHVZ]*)/g)].map(
		([, letter, numbers]) => ({
			letter: letter ?? "",
			numbers: (numbers ?? "")
				.split(/[\s,]+/)
				.filter(Boolean)
				.map(Number),
		}),
	);
	const reached: number[] = [];
	let y = 0;
	for (const { letter, numbers } of commands) {
		if (letter === "H") continue;
		if (letter === "V") {
			y = numbers[0] ?? y;
			reached.push(y);
			continue;
		}
		if (letter !== "C") {
			// M and L: straight to the point.
			y = numbers[1] ?? y;
			reached.push(y);
			continue;
		}
		const [, y1 = 0, , y2 = 0, , y3 = 0] = numbers;
		for (let step = 0; step <= 200; step += 1) {
			const t = step / 200;
			const u = 1 - t;
			reached.push(
				u * u * u * y +
					3 * u * u * t * y1 +
					3 * u * t * t * y2 +
					t * t * t * y3,
			);
		}
		y = y3;
	}
	return { max: Math.max(...reached), min: Math.min(...reached) };
}

/** Month series as the charts get them, the owner's own among them. */
const SERIES: Record<string, number[]> = {
	"two equal months after a rise (the fix list's $9,600 and $9,600)": [
		0, 4800, 9600, 9600, 7200, 9600,
	],
	"a flat stretch between two steps": [
		1200, 1200, 1200, 9600, 9600, 9600, 0, 0, 0, 3000, 3000, 3000,
	],
	"a spike in an empty year": [0, 0, 0, 0, 0, 12500, 0, 0, 0, 0, 0, 0],
	"a saw": [100, 9000, 150, 8800, 90, 9100, 60],
	"an occupancy percentage at its ceiling": [75, 100, 100, 83.3, 100, 100],
};

const TOLERANCE = 1e-6;

describe("a chart's curve stays inside its data (P2-1)", () => {
	it.each(Object.entries(SERIES))(
		"monotone, %s: never above the highest month, never below the lowest",
		(_, values) => {
			const { max, min } = curveRange(values, curveMonotoneX);
			expect(max).toBeLessThanOrEqual(Math.max(...values) + TOLERANCE);
			expect(min).toBeGreaterThanOrEqual(Math.min(...values) - TOLERANCE);
		},
	);

	it.each([
		["linear", curveLinear],
		["stepAfter", curveStepAfter],
	] as const)("%s stays inside every series too", (_, curve) => {
		for (const values of Object.values(SERIES)) {
			const { max, min } = curveRange(values, curve);
			expect(max).toBeLessThanOrEqual(Math.max(...values) + TOLERANCE);
			expect(min).toBeGreaterThanOrEqual(Math.min(...values) - TOLERANCE);
		}
	});

	// The sampling's own control: the curve the charts used to draw.
	it("the natural spline rises above two equal months of $9,600, and dips below $0", () => {
		const hump = curveRange([0, 4800, 9600, 9600, 7200, 9600], curveNatural);
		expect(hump.max).toBeGreaterThan(9600 + 50);
		const dip = curveRange(
			[0, 0, 0, 0, 0, 12500, 0, 0, 0, 0, 0, 0],
			curveNatural,
		);
		expect(dip.min).toBeLessThan(-50);
	});
});

/** Curve types that pass through their points and never leave their range. */
const SAFE_TYPES = new Set([
	"monotone",
	"monotoneX",
	"linear",
	"step",
	"stepBefore",
	"stepAfter",
]);

/** Every production .tsx file under `dir` (no tests, no test mocks). */
function productionFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "__tests__" || path === join("src", "test")
				? []
				: productionFiles(path);
		}
		return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)
			? [path]
			: [];
	});
}

/** Each `<Area ... />` and `<Line ... />` element of `source`, as written. */
function seriesElements(source: string): string[] {
	return [...source.matchAll(/<(?:Area|Line)\s[\s\S]*?\/>/g)].map(
		(match) => match[0],
	);
}

describe("every line and area series states a curve that cannot overshoot (P2-1)", () => {
	const charts = productionFiles("src")
		.map((file) => ({ file, source: readFileSync(file, "utf8") }))
		.filter(({ source }) => /from "recharts"/.test(source))
		.flatMap(({ file, source }) =>
			seriesElements(source).map((element) => ({
				file,
				dataKey: /dataKey="([^"]+)"/.exec(element)?.[1] ?? "?",
				type: /\stype="([^"]+)"/.exec(element)?.[1] ?? null,
				// A `type={...}` expression is a curve this scan cannot read.
				computed: /\stype=\{/.test(element),
			})),
		);

	it("finds the charts' series: the Overview's, the Financial's, the Dashboard's and the trends'", () => {
		expect([...new Set(charts.map((chart) => chart.file))].sort()).toEqual([
			"src/app/(owner)/analytics/financial/revenue-expense-chart.tsx",
			"src/components/analytics/maintenance-charts.tsx",
			"src/components/analytics/property-charts.tsx",
			"src/components/dashboard/chart-area-interactive.tsx",
			"src/components/dashboard/components/kpi-sparkline.tsx",
			"src/components/dashboard/components/revenue-area-chart.tsx",
		]);
		expect(charts).toHaveLength(10);
	});

	it("each one's type is a literal from the safe set", () => {
		expect(
			charts.filter(
				(chart) =>
					chart.computed || chart.type === null || !SAFE_TYPES.has(chart.type),
			),
		).toEqual([]);
	});
});
