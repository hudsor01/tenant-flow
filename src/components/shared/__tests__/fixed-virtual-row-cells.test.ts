/**
 * No cell outgrows its fixed-height virtual row (66.4-22).
 *
 * THE DEFECT. The Chrome check of phase 66.4 found a needless vertical
 * scrollbar on /expenses with one row: the scroll box measured 111px of
 * content in 109px. A fixed virtual row is absolutely positioned at the
 * virtualizer's height (`getVirtualRowStyle`: 64px on /expenses and
 * /properties, 56px on /tenants), less the `divide-y` divider's 1px, and
 * centres its cells. The actions cell held a 44px touch-floor button inside
 * `py-3` (68px) or `py-2` (60px), so it overhung the row by 2px at each
 * edge, and the last row's overhang ran past the `<tbody>` spacer: 2px of
 * scroll on every page of /expenses, /tenants (211 in 209 with three rows)
 * and /properties. The padding did nothing else: the row is the height, and
 * its `items-center` centres the cell either way. Fixed rows' cells now carry
 * no vertical padding.
 *
 * HOW IT IS READ. Every non-test module under src that calls
 * `getVirtualRowStyle` without `{ measured: true }` renders a fixed row (a
 * measured row grows to its cells, so padding is safe there). In each, every
 * `<td>`'s className expression is read: its string literals, and the
 * per-column class constants it names (resolved from the modules that define
 * them), must hold no vertical padding utility at any variant. And each fixed
 * row's height, less the divider, must hold the 44px touch floor (Button's
 * `min-h-11`), the tallest thing a cell renders.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPENSE_COLUMN_CLASS } from "#components/expenses/expenses-table-row";
import { PROPERTY_COLUMN_CLASS } from "#components/properties/property-table-types";
import { TENANT_COLUMN_CLASS } from "#components/tenants/tenant-table-helpers";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

/** The `divide-y` divider inside every row but the last (border-box). */
const DIVIDER_PX = 1;
/** Button's touch floor, `min-h-11` on every size (`#components/ui/button`). */
const TOUCH_FLOOR_PX = 44;

/** Each fixed row, with the table whose virtualizer sizes it. */
const FIXED_ROWS: Record<string, string> = {
	"src/components/expenses/expenses-table-row.tsx":
		"src/components/expenses/expenses-table.tsx",
	"src/components/properties/property-table-row.tsx":
		"src/components/properties/property-table.tsx",
	"src/components/tenants/tenant-table-row.tsx":
		"src/components/tenants/tenant-table.tsx",
};

/** The per-column class constants the fixed rows' cells use. */
const COLUMN_CONSTANTS: Record<string, Readonly<Record<string, string>>> = {
	EXPENSE_COLUMN_CLASS,
	PROPERTY_COLUMN_CLASS,
	TENANT_COLUMN_CLASS,
};

/**
 * A utility that pads the block axis: `p-*`, `py-*`, `pt-*`, `pb-*`, the
 * logical `pbs-*`/`pbe-*`, at any variant chain, important or not.
 */
const VERTICAL_PADDING = /^(?:[^:\s]+:)*!?(?:p|py|pt|pb|pbs|pbe)-\S+$/;

function verticalPadding(classes: string): string[] {
	return classes
		.split(/\s+/)
		.filter((token) => token !== "" && VERTICAL_PADDING.test(token));
}

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "__tests__" ? [] : sourceFiles(path);
		}
		return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
			? [path]
			: [];
	});
}

/** The text of the balanced `{...}` or quoted value starting at `start`. */
function attributeValue(source: string, start: number): string {
	const open = source[start];
	if (open === '"' || open === "'") {
		const end = source.indexOf(open, start + 1);
		return source.slice(start, end + 1);
	}
	if (open !== "{") throw new Error(`unread attribute value at ${start}`);
	let depth = 0;
	for (let i = start; i < source.length; i += 1) {
		if (source[i] === "{") depth += 1;
		if (source[i] === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(start, i + 1);
		}
	}
	throw new Error(`unbalanced attribute value at ${start}`);
}

/** Every `<td>`'s className expression in a module's source. */
function cellClassNames(source: string): string[] {
	const out: string[] = [];
	for (const match of source.matchAll(/<td\b/g)) {
		const from = match.index ?? 0;
		const attr = source.indexOf("className=", from);
		const tagEnd = source.indexOf("role=", from);
		if (attr === -1 || (tagEnd !== -1 && attr > tagEnd)) {
			throw new Error(`a <td> without a className before its role: ${from}`);
		}
		out.push(attributeValue(source, attr + "className=".length));
	}
	return out;
}

/** The classes a className expression can apply: literals and constants. */
function expressionClasses(expression: string): string[] {
	const literals = [
		...expression.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g),
	].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
	const constants = [
		...expression.matchAll(/\b([A-Z][A-Z0-9_]*_COLUMN_CLASS)\.(\w+)/g),
	].map((m) => {
		const [, name = "", key = ""] = m;
		const table = COLUMN_CONSTANTS[name];
		const value = table?.[key];
		if (value === undefined) {
			throw new Error(`unresolved column class ${name}.${key}`);
		}
		return value;
	});
	return [...literals, ...constants];
}

const fixedRowModules = sourceFiles(SRC)
	.filter((path) => {
		const source = readFileSync(path, "utf8");
		const calls = [...source.matchAll(/getVirtualRowStyle\(([^)]*)\)/g)];
		return calls.some((call) => !/measured:\s*true/.test(call[1] ?? ""));
	})
	.filter((path) => !path.endsWith("virtualized-table-row.ts"))
	.map((path) => relative(ROOT, path))
	.sort();

describe("fixed-height virtual rows", () => {
	it("are the three known tables (so the scan below reads something)", () => {
		expect(fixedRowModules).toEqual(Object.keys(FIXED_ROWS).sort());
	});

	it("reads a vertical padding utility, and only that (positive control)", () => {
		expect(verticalPadding("px-4 py-3")).toEqual(["py-3"]);
		expect(
			verticalPadding("p-2 md:pt-1 !pb-0.5 pbs-2 lg:hover:py-[3px]"),
		).toEqual(["p-2", "md:pt-1", "!pb-0.5", "pbs-2", "lg:hover:py-[3px]"]);
		expect(verticalPadding("px-4 ps-2 pe-2 pl-1 pr-1 shrink-0 w-28")).toEqual(
			[],
		);
		expect(
			cellClassNames(
				'<td className={cn(EXPENSE_COLUMN_CLASS.date, "px-4 py-3")} role="cell">',
			).flatMap((expression) =>
				verticalPadding(expressionClasses(expression).join(" ")),
			),
		).toEqual(["py-3"]);
	});

	it.each(Object.keys(FIXED_ROWS))(
		"%s: no cell pads the block axis",
		(file) => {
			const expressions = cellClassNames(
				readFileSync(join(ROOT, file), "utf8"),
			);
			expect(expressions.length).toBeGreaterThan(0);
			const padded = expressions.filter(
				(expression) =>
					verticalPadding(expressionClasses(expression).join(" ")).length > 0,
			);
			expect(padded).toEqual([]);
		},
	);

	it.each(Object.entries(FIXED_ROWS))(
		"%s: the row holds the 44px touch floor",
		(_row, table) => {
			const source = readFileSync(join(ROOT, table), "utf8");
			const sizes = [...source.matchAll(/estimateSize:\s*\(\)\s*=>\s*(\d+)/g)];
			expect(sizes).toHaveLength(1);
			const height = Number(sizes[0]?.[1]);
			expect(height - DIVIDER_PX).toBeGreaterThanOrEqual(TOUCH_FLOOR_PX);
		},
	);
});
