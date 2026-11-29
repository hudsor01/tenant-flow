/**
 * Every chart draws through the shadcn chart primitives: ChartContainer
 * (#components/ui/chart) for the responsive, themed frame, and ChartTooltip /
 * ChartLegend with their Content components (#components/ui/chart-tooltip).
 * recharts' bare ResponsiveContainer, Tooltip and Legend drew an unthemed
 * frame and a white default tooltip (the admin funnel did), so only the two
 * primitive files may import them from recharts.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const PRIMITIVES = new Set([
	"src/components/ui/chart.tsx",
	"src/components/ui/chart-tooltip.tsx",
]);
const WRAPPED = new Set(["ResponsiveContainer", "Tooltip", "Legend"]);

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			return name === "__tests__" || name === "test" ? [] : sources(path);
		}
		return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
	});
}

/** The names a file imports from "recharts" (named imports only). */
function rechartsImports(source: string): string[] {
	return [
		...source.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"recharts"/g),
	].flatMap((match) =>
		(match[1] ?? "")
			.split(",")
			.map(
				(name) =>
					name
						.trim()
						.replace(/^type\s+/, "")
						.split(/\s+as\s+/)[0] ?? "",
			)
			.filter(Boolean),
	);
}

describe("charts use the shadcn chart primitives", () => {
	it("the import reader sees a wrapped name in a multi-line import", () => {
		expect(
			rechartsImports('import {\n\tBar,\n\tTooltip as T,\n} from "recharts";'),
		).toEqual(["Bar", "Tooltip"]);
	});

	it("no file outside the primitives imports recharts' ResponsiveContainer, Tooltip or Legend", () => {
		const root = process.cwd();
		const hits = sources(join(root, "src")).flatMap((file) => {
			const path = relative(root, file);
			if (PRIMITIVES.has(path)) return [];
			return rechartsImports(readFileSync(file, "utf8"))
				.filter((name) => WRAPPED.has(name))
				.map((name) => `${path}: ${name}`);
		});
		expect(hits).toEqual([]);
	});
});
