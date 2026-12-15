/**
 * No cell outgrows its fixed-height virtual row (66.4-22).
 *
 * THE DEFECT. The Chrome check of phase 66.4 found a needless vertical
 * scrollbar on /expenses with one row: the scroll box measured 111px of
 * content in 109px. A fixed virtual row is absolutely positioned at the
 * virtualizer's height (`getVirtualRowStyle`: 64px on /expenses and
 * /properties, 56px on /tenants), less the `divide-y` divider's 1px, and
 * centres its cells. The actions cell held a 44px touch-floor button inside
 * 12px of padding above and below (68px; 8px, 60px, on /tenants), so it
 * overhung the row by 2px at each edge, and the last row's overhang ran past
 * the `<tbody>` spacer: 2px of scroll on /expenses, /tenants (211 in 209
 * with three rows) and /properties. The padding did nothing else: the row is
 * the height, and its `items-center` centres the cell either way.
 *
 * WHY THE CASCADE IS READ, NOT THE CLASS STRING. The first fix deleted the
 * cells' `py-3`/`py-2` and its guard asserted no vertical padding class was
 * left; Chrome still measured 12px, because globals.css' `@layer base` gives
 * every `th, td` `padding: 0.75rem 1rem`. A class-absence check passes
 * against exactly that state. Each cell's classes are therefore compiled by
 * the project's Tailwind with the real globals.css, and the padding-top and
 * padding-bottom that win the cascade (layer, then specificity, then source
 * order; media conditions at each width read) must be 0 at every width. The
 * planted negatives show the pre-fix states (no class, and `py-3`) resolve
 * to 12px here.
 *
 * WHICH ROWS. Every non-test module under src that calls
 * `getVirtualRowStyle` without `{ measured: true }` renders a fixed row (a
 * measured row grows to its cells, so padding is safe there). Each fixed
 * row's height, less the divider, must also hold the 44px touch floor
 * (Button's `min-h-11`), the tallest thing a cell renders.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { AtRule, ChildNode, Container, Root, Rule } from "postcss";
import { describe, expect, it } from "vitest";
import { EXPENSE_COLUMN_CLASS } from "#components/expenses/expenses-table-row";
import { PROPERTY_COLUMN_CLASS } from "#components/properties/property-table-types";
import { RENT_ROLL_ITEM_HEIGHT } from "#components/rent-roll/rent-roll-items";
import { RENT_ROLL_COLUMN_CLASS } from "#components/rent-roll/rent-roll-table-row";
import { VIRTUAL_ROW_CLASS } from "#components/shared/virtualized-table-row";
import { TENANT_COLUMN_CLASS } from "#components/tenants/tenant-table-helpers";
import { compileCandidates, parseCss } from "#test/utils/tailwind-engine";

const ENGINE_TIMEOUT_MS = 60_000;
const ROOT = process.cwd();
const SRC = join(ROOT, "src");

/** The `divide-y` divider inside every row but the last (border-box). */
const DIVIDER_PX = 1;
/** Button's touch floor, `min-h-11` on every size (`#components/ui/button`). */
const TOUCH_FLOOR_PX = 44;
/** Viewport widths the media conditions are read at: below and at each breakpoint. */
const WIDTHS = [320, 640, 768, 1024, 1280, 1536, 1920] as const;
const ROOT_FONT_PX = 16;

/** Each fixed row, with the table whose virtualizer sizes it. */
const FIXED_ROWS: Record<string, string> = {
	"src/components/expenses/expenses-table-row.tsx":
		"src/components/expenses/expenses-table.tsx",
	"src/components/properties/property-table-row.tsx":
		"src/components/properties/property-table.tsx",
	"src/components/rent-roll/rent-roll-table-row.tsx":
		"src/components/rent-roll/rent-roll-table.tsx",
	"src/components/tenants/tenant-table-row.tsx":
		"src/components/tenants/tenant-table.tsx",
};

/** The per-column class constants the fixed rows' cells use. */
const COLUMN_CONSTANTS: Record<string, Readonly<Record<string, string>>> = {
	EXPENSE_COLUMN_CLASS,
	PROPERTY_COLUMN_CLASS,
	RENT_ROLL_COLUMN_CLASS,
	TENANT_COLUMN_CLASS,
};

/**
 * The rent roll sizes its rows by kind (66.5 UI-04: property header 44px,
 * lease or vacant 64px, subtotal 56px) rather than with one estimateSize; its
 * touch-floor check reads the kind that holds the button.
 */
const SIZED_BY_KIND = "src/components/rent-roll/rent-roll-table-row.tsx";

// ---------------------------------------------------------------- source scan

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
		const tagEnd = source.indexOf(">", from);
		if (attr === -1 || attr > tagEnd) {
			throw new Error(`a <td> without a className at ${from}`);
		}
		out.push(attributeValue(source, attr + "className=".length));
	}
	return out;
}

/** The classes a className expression applies: its literals and constants. */
function expressionClasses(expression: string): string[] {
	const literals = [
		...expression.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g),
	].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
	const constants = [
		...expression.matchAll(/\b([A-Z][A-Z0-9_]*_COLUMN_CLASS)\.(\w+)/g),
	].map((m) => {
		const [, name = "", key = ""] = m;
		const value = COLUMN_CONSTANTS[name]?.[key];
		if (value === undefined) {
			throw new Error(`unresolved column class ${name}.${key}`);
		}
		return value;
	});
	return [...literals, ...constants]
		.join(" ")
		.split(/\s+/)
		.filter((token) => token !== "");
}

const fixedRowModules = sourceFiles(SRC)
	.filter((path) => !path.endsWith("virtualized-table-row.ts"))
	.filter((path) => {
		const source = readFileSync(path, "utf8");
		const calls = [...source.matchAll(/getVirtualRowStyle\(([^)]*)\)/g)];
		return calls.some((call) => !/measured:\s*true/.test(call[1] ?? ""));
	})
	.map((path) => relative(ROOT, path))
	.sort();

// ------------------------------------------------------------ cascade reading

/** Splits on top-level `sep`, leaving parenthesised groups whole. */
function splitTopLevel(text: string, sep: RegExp): string[] {
	const parts: string[] = [];
	let depth = 0;
	let current = "";
	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i] ?? "";
		if (ch === "\\") {
			current += ch + (text[i + 1] ?? "");
			i += 1;
			continue;
		}
		if (ch === "(" || ch === "[") depth += 1;
		if (ch === ")" || ch === "]") depth -= 1;
		if (depth === 0 && sep.test(ch)) {
			parts.push(current);
			current = "";
			continue;
		}
		current += ch;
	}
	parts.push(current);
	return parts.map((part) => part.trim()).filter((part) => part !== "");
}

type Specificity = readonly [number, number, number];

function addSpecificity(a: Specificity, b: Specificity): Specificity {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function compareSpecificity(a: Specificity, b: Specificity): number {
	return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Selectors Level 4 specificity of one complex selector. */
function specificity(selector: string): Specificity {
	let total: Specificity = [0, 0, 0];
	let i = 0;
	const readName = () => {
		let name = "";
		while (i < selector.length) {
			const ch = selector[i] ?? "";
			if (ch === "\\") {
				name += ch + (selector[i + 1] ?? "");
				i += 2;
				continue;
			}
			if (!/[\w-]/.test(ch)) break;
			name += ch;
			i += 1;
		}
		return name;
	};
	const readParens = () => {
		let depth = 0;
		const start = i;
		for (; i < selector.length; i += 1) {
			const ch = selector[i];
			if (ch === "\\") {
				i += 1;
				continue;
			}
			if (ch === "(") depth += 1;
			if (ch === ")") {
				depth -= 1;
				if (depth === 0) {
					i += 1;
					return selector.slice(start + 1, i - 1);
				}
			}
		}
		throw new Error(`unbalanced selector: ${selector}`);
	};
	while (i < selector.length) {
		const ch = selector[i] ?? "";
		if (ch === "#") {
			i += 1;
			readName();
			total = addSpecificity(total, [1, 0, 0]);
		} else if (ch === ".") {
			i += 1;
			readName();
			total = addSpecificity(total, [0, 1, 0]);
		} else if (ch === "[") {
			while (i < selector.length && selector[i] !== "]") {
				i += selector[i] === "\\" ? 2 : 1;
			}
			i += 1;
			total = addSpecificity(total, [0, 1, 0]);
		} else if (ch === ":") {
			const element = selector[i + 1] === ":";
			i += element ? 2 : 1;
			const name = readName();
			const args = selector[i] === "(" ? readParens() : null;
			if (element) {
				total = addSpecificity(total, [0, 0, 1]);
			} else if (name === "where") {
				// zero
			} else if (["is", "not", "has"].includes(name) && args !== null) {
				const most = splitTopLevel(args, /,/)
					.map(specificity)
					.sort(compareSpecificity)
					.at(-1);
				if (most) total = addSpecificity(total, most);
			} else {
				total = addSpecificity(total, [0, 1, 0]);
			}
		} else if (/[a-zA-Z]/.test(ch)) {
			readName();
			total = addSpecificity(total, [0, 0, 1]);
		} else {
			i += 1;
		}
	}
	return total;
}

/**
 * Does a compiled media condition hold at `width` px? A condition on anything
 * but the width (`prefers-reduced-motion`, `hover`, `print`) is read as
 * holding: a padding it set would then reach the cell and be seen.
 */
function holds(params: string, width: number): boolean {
	return splitTopLevel(params, /,/).some((query) => {
		const text = query.trim();
		if (!/width/.test(text)) return true;
		const negated = /^not all and /.test(text);
		const m =
			/^(?:not all and )?\((min|max)-width: ?([\d.]+)(rem|px)\)$/.exec(text) ??
			/^\(width ([<>]=?) ?([\d.]+)(rem|px)\)$/.exec(text);
		if (!m) throw new Error(`unread media condition: ${params}`);
		const bound = Number(m[2]) * (m[3] === "rem" ? ROOT_FONT_PX : 1);
		const op = m[1];
		const value =
			op === "min" || op === ">="
				? width >= bound
				: op === "max" || op === "<="
					? width <= bound
					: op === ">"
						? width > bound
						: width < bound;
		return negated ? !value : value;
	});
}

/** The `--spacing` the compiled theme declares, in px. */
function spacingPx(root: Root): number {
	let found: string | undefined;
	root.walkDecls("--spacing", (decl) => {
		found ??= decl.value;
	});
	if (found === undefined) throw new Error("no --spacing in the compiled CSS");
	return lengthPx(found, 0);
}

/** A padding length in px: 0, px, rem or `calc(var(--spacing) * N)`. */
function lengthPx(value: string, spacing: number): number {
	const text = value.trim();
	if (text === "0") return 0;
	const unit = /^(-?[\d.]+)(px|rem)$/.exec(text);
	if (unit) {
		return Number(unit[1]) * (unit[2] === "rem" ? ROOT_FONT_PX : 1);
	}
	const step = /^calc\(var\(--spacing\) \* (-?[\d.]+)\)$/.exec(text);
	if (step) return Number(step[1]) * spacing;
	throw new Error(`unread padding length: ${value}`);
}

interface Winner {
	layer: number;
	specificity: Specificity;
	order: number;
	value: string;
}

/** The block-axis longhands a padding declaration writes. */
function blockLonghands(
	prop: string,
	value: string,
): Array<["top" | "bottom", string]> {
	const parts = splitTopLevel(value, /\s/);
	switch (prop) {
		case "padding": {
			const top = parts[0] ?? "";
			return [
				["top", top],
				["bottom", parts[2] ?? top],
			];
		}
		case "padding-block": {
			const start = parts[0] ?? "";
			return [
				["top", start],
				["bottom", parts[1] ?? start],
			];
		}
		case "padding-top":
		case "padding-block-start":
			return [["top", value]];
		case "padding-bottom":
		case "padding-block-end":
			return [["bottom", value]];
		default:
			return [];
	}
}

/** A body cell of a fixed virtual row, carrying `classes`. */
function fixedRowCell(classes: readonly string[]): HTMLTableCellElement {
	document.body.replaceChildren();
	const table = document.createElement("table");
	table.className = "grid w-full";
	const body = document.createElement("tbody");
	body.className = "relative grid divide-y divide-border";
	const row = document.createElement("tr");
	row.className = VIRTUAL_ROW_CLASS;
	const cell = document.createElement("td");
	cell.className = classes.join(" ");
	row.append(cell);
	body.append(row);
	table.append(body);
	document.body.append(table);
	return cell;
}

/**
 * The px padding-top and padding-bottom the compiled cascade gives a fixed
 * row's cell carrying `classes`, at each width.
 */
async function cellBlockPadding(
	classes: readonly string[],
): Promise<Array<{ width: number; top: number; bottom: number }>> {
	const root = parseCss(await compileCandidates(classes));
	const cell = fixedRowCell(classes);
	const spacing = spacingPx(root);

	// A layer ranks by its first appearance, block or statement (the compiled
	// sheet declares properties, theme, base, components, utilities, in that
	// order); unlayered rules outrank every layer.
	const layerOrder: string[] = [];
	root.each((node) => {
		if (node.type === "atrule" && (node as AtRule).name === "layer") {
			for (const name of splitTopLevel((node as AtRule).params, /,/)) {
				if (!layerOrder.includes(name)) layerOrder.push(name);
			}
		}
	});
	if (!layerOrder.includes("base") || !layerOrder.includes("utilities")) {
		throw new Error(`unread layer order: ${layerOrder.join(", ")}`);
	}
	const layerRank = (name: string | null) =>
		name === null ? layerOrder.length : layerOrder.indexOf(name);

	return WIDTHS.map((width) => {
		const winners: Partial<Record<"top" | "bottom", Winner>> = {};
		let order = 0;
		const visit = (container: Container, layer: string | null) => {
			container.each((node: ChildNode) => {
				order += 1;
				if (node.type === "atrule") {
					const at = node as AtRule;
					if (at.name === "layer" && at.nodes) {
						visit(at, layer === null ? at.params : `${layer}.${at.params}`);
					} else if (at.name === "media") {
						if (holds(at.params, width)) visit(at, layer);
					} else if (at.name === "supports" && at.nodes) {
						visit(at, layer);
					}
					return;
				}
				if (node.type !== "rule") return;
				const rule = node as Rule;
				const matched = splitTopLevel(rule.selector, /,/).filter((part) => {
					try {
						return cell.matches(part);
					} catch {
						return false;
					}
				});
				if (matched.length === 0) return;
				const spec = matched
					.map(specificity)
					.sort(compareSpecificity)
					.at(-1) ?? [0, 0, 0];
				const rank = layerRank(
					layer === null ? null : (layer.split(".")[0] ?? null),
				);
				rule.walkDecls((decl) => {
					for (const [side, value] of blockLonghands(decl.prop, decl.value)) {
						const current = winners[side];
						const candidate: Winner = {
							layer: rank,
							specificity: spec,
							order,
							value,
						};
						const beats =
							!current ||
							candidate.layer > current.layer ||
							(candidate.layer === current.layer &&
								(compareSpecificity(
									candidate.specificity,
									current.specificity,
								) > 0 ||
									(compareSpecificity(
										candidate.specificity,
										current.specificity,
									) === 0 &&
										candidate.order >= current.order)));
						if (beats) winners[side] = candidate;
					}
				});
			});
		};
		visit(root, null);
		return {
			width,
			top: winners.top ? lengthPx(winners.top.value, spacing) : 0,
			bottom: winners.bottom ? lengthPx(winners.bottom.value, spacing) : 0,
		};
	});
}

const ZERO_EVERYWHERE = WIDTHS.map((width) => ({ width, top: 0, bottom: 0 }));

describe("fixed-height virtual rows", () => {
	it("are the four known tables (so the scan below reads something)", () => {
		expect(fixedRowModules).toEqual(Object.keys(FIXED_ROWS).sort());
	});

	it(
		"planted negatives: the base th/td rule pads a cell that does not cancel it",
		async () => {
			// The state the first fix shipped: no vertical padding class at all.
			expect(await cellBlockPadding(["flex", "w-14", "px-4"])).toEqual(
				WIDTHS.map((width) => ({ width, top: 12, bottom: 12 })),
			);
			// The original defect.
			expect(await cellBlockPadding(["flex", "px-4", "py-3"])).toEqual(
				WIDTHS.map((width) => ({ width, top: 12, bottom: 12 })),
			);
			// A responsive class is read at its breakpoint.
			expect(await cellBlockPadding(["px-4", "py-0", "md:py-2"])).toEqual(
				WIDTHS.map((width) => ({
					width,
					top: width >= 768 ? 8 : 0,
					bottom: width >= 768 ? 8 : 0,
				})),
			);
			// The fix.
			expect(await cellBlockPadding(["flex", "px-4", "py-0"])).toEqual(
				ZERO_EVERYWHERE,
			);
		},
		ENGINE_TIMEOUT_MS,
	);

	it.each(Object.keys(FIXED_ROWS))(
		"%s: every cell computes zero block padding at every width",
		async (file) => {
			const expressions = cellClassNames(
				readFileSync(join(ROOT, file), "utf8"),
			);
			expect(expressions.length).toBeGreaterThan(0);
			for (const expression of expressions) {
				const padding = await cellBlockPadding(expressionClasses(expression));
				expect({ expression, padding }).toEqual({
					expression,
					padding: ZERO_EVERYWHERE,
				});
			}
		},
		ENGINE_TIMEOUT_MS,
	);

	it.each(Object.entries(FIXED_ROWS).filter(([row]) => row !== SIZED_BY_KIND))(
		"%s: the row holds the 44px touch floor",
		(_row, table) => {
			const source = readFileSync(join(ROOT, table), "utf8");
			const sizes = [...source.matchAll(/estimateSize:\s*\(\)\s*=>\s*(\d+)/g)];
			expect(sizes).toHaveLength(1);
			const height = Number(sizes[0]?.[1]);
			expect(height - DIVIDER_PX).toBeGreaterThanOrEqual(TOUCH_FLOOR_PX);
		},
	);

	it(`${SIZED_BY_KIND}: the lease row, the one kind with a button, holds the 44px touch floor`, () => {
		const table = readFileSync(
			join(ROOT, FIXED_ROWS[SIZED_BY_KIND] ?? ""),
			"utf8",
		);
		expect(table).toMatch(
			/estimateSize:\s*\(index\)\s*=>\s*RENT_ROLL_ITEM_HEIGHT\[/,
		);
		const row = readFileSync(join(ROOT, SIZED_BY_KIND), "utf8");
		const leaseRow = row.slice(
			row.indexOf("function LeaseRow("),
			row.indexOf("function VacantRow("),
		);
		expect(leaseRow.length).toBeGreaterThan(0);
		expect(row.match(/<(IconButton|Button)\b/g)).toHaveLength(1);
		expect(leaseRow).toMatch(/<IconButton\b/);
		expect(RENT_ROLL_ITEM_HEIGHT.lease - DIVIDER_PX).toBeGreaterThanOrEqual(
			TOUCH_FLOOR_PX,
		);
	});
});
