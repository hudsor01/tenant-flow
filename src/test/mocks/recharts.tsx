/**
 * Recharts mock for Vitest tests
 * Provides mock implementations of recharts components that render as simple divs
 *
 * A test that needs what recharts would draw from a function or element prop
 * (an axis tick formatter, the tooltip or legend `content`) sets a probe with
 * `setRechartsProbe`: YAxis then prints each probe tick through its
 * `tickFormatter`, Tooltip renders its `content` with the probe's tooltip
 * state, and Legend its `content` with the probe's payload, inside the chart's
 * own ChartContainer context. `resetRechartsProbe` clears it. XAxis prints
 * each of its own `ticks` (or, without them, each probe `xTicks` value)
 * through its `tick` function when it has one (as recharts calls it, with
 * the tick's payload and Recharts' tick class), else through its
 * `tickFormatter`, and states its `height`; Area states its curve `type`.
 * `usePlotArea` returns the probe's `plotArea`, undefined until a test sets
 * one (as recharts returns before the chart is measured).
 */
import { cloneElement, isValidElement, type ReactNode } from "react";

interface RechartsProbe {
	yTicks?: number[];
	xTicks?: string[];
	plotArea?: { x: number; y: number; width: number; height: number };
	tooltip?: {
		active: boolean;
		label?: string;
		payload: Array<Record<string, unknown>>;
	};
	legend?: Array<Record<string, unknown>>;
}

let probe: RechartsProbe = {};

export function setRechartsProbe(next: RechartsProbe) {
	probe = next;
}

export function resetRechartsProbe() {
	probe = {};
}

interface ContainerProps {
	children?: ReactNode;
}

interface ChartProps extends ContainerProps {
	data?: unknown[];
	width?: number;
	height?: number;
}

interface AxisProps {
	dataKey?: string;
	yAxisId?: string;
	tickFormatter?: (value: number, index: number) => string;
	interval?: number | string;
	domain?: readonly unknown[];
	allowDecimals?: boolean;
}

interface XAxisTickProps {
	x: number;
	y: number;
	index: number;
	payload: { value: string; index: number; coordinate: number; offset: 0 };
	className: string;
	fill: undefined;
}

interface XAxisProps {
	dataKey?: string;
	interval?: number | string;
	ticks?: readonly string[];
	minTickGap?: number;
	height?: number;
	tickFormatter?: (value: string, index: number) => string;
	tick?: unknown;
}

/** The plot area a test set with `setRechartsProbe`, as recharts' hook. */
export function usePlotArea() {
	return probe.plotArea;
}

interface TooltipProps {
	content?: unknown;
}

interface BarProps {
	dataKey?: string;
	fill?: string;
	stroke?: string;
	name?: string;
}

interface PieProps {
	data?: unknown[];
	dataKey?: string;
	nameKey?: string;
	cx?: string | number;
	cy?: string | number;
	innerRadius?: number;
	outerRadius?: number;
	fill?: string;
	stroke?: string;
	strokeWidth?: number;
	label?: boolean | unknown;
	labelLine?: boolean;
	isAnimationActive?: boolean;
	children?: ReactNode;
}

interface LegendProps {
	verticalAlign?: string;
	content?: unknown;
}

export const ResponsiveContainer = ({ children }: ContainerProps) => (
	<div data-testid="responsive-container">{children}</div>
);

export const BarChart = ({ children, data }: ChartProps) => (
	<svg data-testid="bar-chart" data-data={JSON.stringify(data)}>
		{children}
	</svg>
);

export const Bar = ({ dataKey, fill, stroke, name }: BarProps) => (
	<g
		data-testid="bar"
		data-key={dataKey}
		data-fill={fill}
		data-stroke={stroke}
		data-name={name}
	/>
);

export const XAxis = ({
	dataKey,
	interval,
	ticks,
	minTickGap,
	height,
	tickFormatter,
	tick,
}: XAxisProps) => (
	<g
		data-testid="x-axis"
		data-key={dataKey}
		data-interval={interval === undefined ? undefined : String(interval)}
		data-ticks={ticks === undefined ? undefined : JSON.stringify(ticks)}
		data-min-tick-gap={
			minTickGap === undefined ? undefined : String(minTickGap)
		}
		data-height={height === undefined ? undefined : String(height)}
	>
		{(ticks ?? probe.xTicks)?.map((value, index) =>
			typeof tick === "function" ? (
				<g key={value} data-testid="x-tick">
					{(tick as (props: XAxisTickProps) => ReactNode)({
						x: index * 40,
						y: 0,
						index,
						payload: { value, index, coordinate: index * 40, offset: 0 },
						className: "recharts-cartesian-axis-tick-value",
						fill: undefined,
					})}
				</g>
			) : (
				<text key={value} data-testid="x-tick">
					{tickFormatter ? tickFormatter(value, index) : value}
				</text>
			),
		)}
	</g>
);

export const YAxis = ({
	dataKey,
	yAxisId,
	tickFormatter,
	domain,
	allowDecimals,
}: AxisProps) => (
	<g
		data-testid="y-axis"
		data-key={dataKey}
		data-axis-id={yAxisId}
		data-domain={domain === undefined ? undefined : JSON.stringify(domain)}
		data-allow-decimals={
			allowDecimals === undefined ? undefined : String(allowDecimals)
		}
	>
		{probe.yTicks?.map((tick, index) => (
			<text key={tick} data-testid="y-tick">
				{tickFormatter ? tickFormatter(tick, index) : String(tick)}
			</text>
		))}
	</g>
);

export const Tooltip = ({ content }: TooltipProps) => (
	<div data-testid="tooltip" data-has-content={!!content}>
		{probe.tooltip && isValidElement<Record<string, unknown>>(content)
			? cloneElement(content, probe.tooltip)
			: null}
	</div>
);

export const Legend = ({ verticalAlign, content }: LegendProps) => (
	<g data-testid="legend" data-align={verticalAlign}>
		{probe.legend && isValidElement<Record<string, unknown>>(content)
			? // recharts hands its content the legend's own props beside the payload.
				cloneElement(content, { payload: probe.legend, verticalAlign })
			: null}
	</g>
);

export const PieChart = ({ children }: ChartProps) => (
	<svg data-testid="pie-chart">{children}</svg>
);

export const Pie = ({
	data,
	dataKey,
	nameKey,
	cx,
	cy,
	innerRadius,
	outerRadius,
	fill,
	stroke,
	strokeWidth,
	label,
	labelLine,
	isAnimationActive,
	children,
}: PieProps) => (
	<g
		data-testid="pie"
		data-data={JSON.stringify(data)}
		data-key={dataKey}
		data-name-key={nameKey}
		data-cx={cx}
		data-cy={cy}
		data-inner-radius={innerRadius}
		data-outer-radius={outerRadius}
		data-fill={fill}
		data-stroke={stroke}
		data-stroke-width={strokeWidth}
		data-has-label={!!label}
		data-label-line={labelLine}
		data-is-animation-active={
			typeof isAnimationActive === "boolean"
				? String(isAnimationActive)
				: undefined
		}
	>
		{children}
	</g>
);

interface LabelProps {
	position?: string;
	content?:
		| ((args: { viewBox?: { cx: number; cy: number } }) => ReactNode)
		| ReactNode;
}

export const Label = ({ position, content }: LabelProps) => {
	if (typeof content === "function") {
		return (
			<g data-testid="pie-label" data-position={position}>
				{content({ viewBox: { cx: 0, cy: 0 } })}
			</g>
		);
	}
	return (
		<g data-testid="pie-label" data-position={position}>
			{content}
		</g>
	);
};

export const LineChart = ({ children, data }: ChartProps) => (
	<svg data-testid="line-chart" data-data={JSON.stringify(data)}>
		{children}
	</svg>
);

export const Line = ({
	dataKey,
	stroke,
	name,
	strokeDasharray,
}: {
	dataKey?: string;
	stroke?: string;
	name?: string;
	strokeDasharray?: string;
}) => (
	<g
		data-testid="line"
		data-key={dataKey}
		data-stroke={stroke}
		data-name={name}
		data-stroke-dasharray={strokeDasharray}
	/>
);

export const AreaChart = ({ children, data }: ChartProps) => (
	<svg data-testid="area-chart" data-data={JSON.stringify(data)}>
		{children}
	</svg>
);

export const Area = ({
	dataKey,
	type,
	fill,
	stroke,
	name,
	strokeWidth,
	isAnimationActive,
	dot,
	activeDot,
	strokeDasharray,
}: {
	dataKey?: string;
	type?: string;
	fill?: string;
	stroke?: string;
	name?: string;
	strokeWidth?: number;
	isAnimationActive?: boolean;
	dot?: boolean | object;
	activeDot?: boolean | object;
	strokeDasharray?: string;
}) => (
	<g
		data-testid="area"
		data-key={dataKey}
		data-type={type}
		data-fill={fill}
		data-stroke={stroke}
		data-name={name}
		data-stroke-dasharray={strokeDasharray}
		data-stroke-width={
			typeof strokeWidth === "number" ? String(strokeWidth) : undefined
		}
		data-is-animation-active={
			typeof isAnimationActive === "boolean"
				? String(isAnimationActive)
				: undefined
		}
		data-dot={typeof dot === "boolean" ? String(dot) : undefined}
		data-active-dot={
			typeof activeDot === "boolean" ? String(activeDot) : undefined
		}
	/>
);

export const CartesianGrid = ({
	strokeDasharray,
}: {
	strokeDasharray?: string;
}) => (
	<g data-testid="cartesian-grid" data-stroke-dasharray={strokeDasharray} />
);

export const ComposedChart = ({ children, data }: ChartProps) => (
	<svg data-testid="composed-chart" data-data={JSON.stringify(data)}>
		{children}
	</svg>
);

export const ReferenceLine = ({
	y,
	stroke,
	strokeDasharray,
}: {
	y?: number;
	stroke?: string;
	strokeDasharray?: string;
}) => (
	<g
		data-testid="reference-line"
		data-y={y}
		data-stroke={stroke}
		data-stroke-dasharray={strokeDasharray}
	/>
);

export const LabelList = ({
	dataKey,
	position,
}: {
	dataKey?: string;
	position?: string;
}) => (
	<g data-testid="label-list" data-key={dataKey} data-position={position} />
);
