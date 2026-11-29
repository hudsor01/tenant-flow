/**
 * ChartLegendContent under the installed recharts: recharts clones the legend
 * content element with its own props (wrapperStyle, iconSize, chartWidth,
 * ...). A rest spread put each one on the legend's div, and React warned once
 * per prop (seen on /analytics/property-performance). The unit suite's console
 * guard fails this test on any such warning.
 */
import { createRequire } from "node:module";
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import { ChartLegendContent } from "#components/ui/chart-tooltip";

// Vitest aliases `recharts` to src/test/mocks/recharts.tsx for every unit
// test; Node's own require resolves the installed package instead.
const real: typeof import("recharts") = createRequire(import.meta.url)(
	"recharts",
);

const CONFIG = {
	occupancy: { label: "Occupancy %", color: "var(--color-chart-1)" },
	rentReceived: { label: "Rent received", color: "var(--color-chart-2)" },
} satisfies ChartConfig;
const DATA = [
	{ name: "Elm St", occupancy: 80, rentReceived: 1200 },
	{ name: "Oak Ave", occupancy: 100, rentReceived: 1800 },
];

describe("ChartLegendContent", () => {
	it("labels each series from the config and puts no recharts prop on the DOM", async () => {
		const { container } = render(
			<ChartContainer config={CONFIG}>
				<real.BarChart width={480} height={240} data={DATA}>
					<real.XAxis dataKey="name" />
					<real.Legend content={<ChartLegendContent />} />
					<real.Bar dataKey="occupancy" isAnimationActive={false} />
					<real.Bar dataKey="rentReceived" isAnimationActive={false} />
				</real.BarChart>
			</ChartContainer>,
		);

		await waitFor(() =>
			expect(container.textContent).toContain("Rent received"),
		);
		expect(container.textContent).toContain("Occupancy %");
		const legend = [...container.querySelectorAll("div")].find(
			(node) =>
				node.textContent?.includes("Occupancy %") &&
				node.className.includes("flex-center"),
		);
		expect(legend).toBeDefined();
		for (const attribute of [
			"wrapperstyle",
			"iconsize",
			"inactivecolor",
			"itemsorter",
			"labelstyle",
			"chartwidth",
			"chartheight",
		]) {
			expect(legend?.hasAttribute(attribute), attribute).toBe(false);
		}
	});
});
