"use client";

import type { ComponentProps, ComponentType, ReactNode } from "react";
import { createContext, useContext, useEffect, useId, useState } from "react";
import * as RechartsPrimitive from "recharts";

import { cn } from "#lib/utils";

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: "", dark: ".dark" } as const;

export type ChartConfig = {
	[k in string]: {
		label?: ReactNode;
		icon?: ComponentType;
	} & (
		| { color?: string; theme?: never }
		| { color?: never; theme: Record<keyof typeof THEMES, string> }
	);
};

type ChartContextProps = {
	config: ChartConfig;
};

const ChartContext = createContext<ChartContextProps | null>(null);

export function useChart() {
	const context = useContext(ChartContext);

	if (!context) {
		throw new Error("useChart must be used within a <ChartContainer />");
	}

	return context;
}

function ChartContainer({
	id,
	className,
	children,
	config,
	...props
}: ComponentProps<"div"> & {
	config: ChartConfig;
	children: ComponentProps<
		typeof RechartsPrimitive.ResponsiveContainer
	>["children"];
}) {
	const uniqueId = useId();
	const chartId = `chart-${id || uniqueId.replace(/:/g, "")}`;

	// Defer ResponsiveContainer mount until the parent div has been laid
	// out AND painted at least once, so Recharts never measures a zero-
	// sized container on its first ResizeObserver callback. Battle-test
	// Session 8 reported "The width(-1) and height(-1) of chart should be
	// greater than 0" once per chart on dashboard mount; PR #722's
	// useEffect-only gate wasn't enough — `useEffect` runs after first
	// commit but before browser layout settles, so ResponsiveContainer's
	// own measurement still caught a zero-sized parent in some flows.
	// `requestAnimationFrame` waits for the next paint, by which point
	// the `aspect-video` flex child has its computed dimensions.
	const [mounted, setMounted] = useState(false);
	useEffect(() => {
		const rafId = requestAnimationFrame(() => setMounted(true));
		return () => cancelAnimationFrame(rafId);
	}, []);

	// Recharts' accessibility layer makes each surface a tab stop (tabIndex 0,
	// arrow keys move the tooltip). Upstream hides its outline; here keyboard
	// focus draws a 2px ring-colored outline inset by its own width, so no
	// overflow-clipping card ancestor can cut it. `outline-solid` is required:
	// `outline-hidden` sets `--tw-outline-style: none`, which `outline-2` reads.
	// The sector rule hides Recharts' default white sector stroke but not one a
	// Pie sets through a token (`stroke="var(--color-card)"`, the occupancy
	// donut's wedge separator): a class rule beats the presentation attribute,
	// so matching every [stroke] painted that separator transparent.
	// The axis rule matches each tick label's own class: recharts 3 draws the
	// labels in a `g.recharts-cartesian-axis-tick-labels` group, apart from the
	// `g.recharts-cartesian-axis-tick` that upstream's `_text` descendant rule
	// targets (recharts 2's markup), so that rule left every label at the grey
	// fill attribute recharts writes. The rule is important (`!`): a default
	// tick label (a money, percent or category axis) is recharts' Text, which
	// writes that grey as an inline style too, and an inline style beats every
	// rule that is not important. So every default label stayed grey, 3.37:1
	// on the dark card (under WCAG AA's 4.5:1), and beside MonthXAxis' months,
	// whose own tick writes only the attribute, the money labels read in
	// another color (the fix pass's finding 1). Every axis label now paints
	// the muted-foreground token: 6.31:1 on the light card, 8.41:1 on the dark
	// (measured in Chrome; chart-axis-tick-fill.test.tsx pins the cascade).
	// chart-recharts-classes.test.tsx matches every rule here against the
	// installed recharts' own SVG. A Pie's own tab stop is an SVG group, which
	// paints no outline: keyboard focus on it paints its sectors' stroke (the
	// donut's 2px separator) in the ring color (it showed only the base 4px
	// ring/20 halo, 1.35:1; 66.2-39 fix round 4, Part 5b).
	return (
		<ChartContext.Provider value={{ config }}>
			<div
				data-slot="chart"
				data-chart={chartId}
				className={cn(
					"[&_.recharts-cartesian-axis-tick-value]:fill-muted-foreground! [&_.recharts-cartesian-grid_line[stroke]]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-polar-grid_[stroke]]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke]]:stroke-border flex aspect-video justify-center text-xs [&_.recharts-dot[stroke]]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-sector]:outline-hidden [&_.recharts-sector:not([stroke^='var('])]:stroke-transparent [&_.recharts-surface]:outline-hidden [&_.recharts-surface:focus-visible]:outline-2 [&_.recharts-surface:focus-visible]:-outline-offset-2 [&_.recharts-surface:focus-visible]:outline-ring [&_.recharts-surface:focus-visible]:outline-solid [&_.recharts-pie:focus-visible_.recharts-sector]:stroke-ring",
					className,
				)}
				{...props}
			>
				<ChartStyle id={chartId} config={config} />
				{mounted ? (
					<RechartsPrimitive.ResponsiveContainer minWidth={1} minHeight={1}>
						{children}
					</RechartsPrimitive.ResponsiveContainer>
				) : null}
			</div>
		</ChartContext.Provider>
	);
}

const ChartStyle = ({ id, config }: { id: string; config: ChartConfig }) => {
	// Guard against undefined config during SSR/static generation
	if (!config || typeof config !== "object") {
		return null;
	}

	const colorConfig = Object.entries(config).filter(
		([, config]) => config?.theme || config?.color,
	);

	if (!colorConfig.length) {
		return null;
	}

	return (
		<style
			dangerouslySetInnerHTML={{
				__html: Object.entries(THEMES)
					.map(
						([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
	.map(([key, itemConfig]) => {
		const color =
			itemConfig.theme?.[theme as keyof typeof itemConfig.theme] ||
			itemConfig.color;
		return color ? `  --color-${key}: ${color};` : null;
	})
	.join("\n")}
}
`,
					)
					.join("\n"),
			}}
		/>
	);
};

// Helper to extract item config from a payload.
export function getPayloadConfigFromPayload(
	config: ChartConfig,
	payload: Record<string, unknown> | undefined,
	key: string,
) {
	if (!payload) {
		return undefined;
	}

	const payloadPayload =
		"payload" in payload &&
		typeof payload.payload === "object" &&
		payload.payload !== null
			? (payload.payload as Record<string, unknown>)
			: undefined;

	let configLabelKey: string = key;

	if (
		key in payload &&
		typeof payload[key as keyof typeof payload] === "string"
	) {
		configLabelKey = payload[key as keyof typeof payload] as string;
	} else if (
		payloadPayload &&
		key in payloadPayload &&
		typeof payloadPayload[key as keyof typeof payloadPayload] === "string"
	) {
		configLabelKey = payloadPayload[
			key as keyof typeof payloadPayload
		] as string;
	}

	return configLabelKey in config
		? config[configLabelKey]
		: config[key as keyof typeof config];
}

export { ChartContainer };
