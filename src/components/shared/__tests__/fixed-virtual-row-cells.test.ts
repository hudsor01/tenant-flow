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
 *
 * ONE DIVIDER BETWEEN ROWS (66.5-24). The body's `divide-y` gives every row
 * but the last a 1px bottom border, and the rows sit flush. The rent roll's
 * subtotal row also carried `border-t`, so Chrome measured a 2px rule above
 * every subtotal where every other line is 1px. For each fixed table, every
 * ordered pair of its row kinds is stacked in its real body, and the upper
 * row's bottom border plus the lower row's top border, read off the same
 * compiled cascade (`var()` and `calc()` evaluated), must be the divider's
 * 1px at every width.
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

/** Every `<tag>`'s className expression in a module's source. */
function tagClassNames(source: string, tag: "td" | "tr" | "tbody"): string[] {
	const out: string[] = [];
	for (const match of source.matchAll(new RegExp(`<${tag}\\b`, "g"))) {
		const from = match.index ?? 0;
		const attr = source.indexOf("className=", from);
		const tagEnd = source.indexOf(">", from);
		if (attr === -1 || attr > tagEnd) {
			throw new Error(`a <${tag}> without a className at ${from}`);
		}
		out.push(attributeValue(source, attr + "className=".length));
	}
	return out;
}

/** The shared class constants a row's className may name. */
const SHARED_CLASSES: Record<string, string> = { VIRTUAL_ROW_CLASS };

/**
 * The classes a className expression applies: its literals and constants. A
 * conditional class (`isSelected && "..."`) is read as applied.
 */
function expressionClasses(expression: string): string[] {
	const literals = [
		...expression.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`/g),
	].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
	const shared = [...expression.matchAll(/\b([A-Z][A-Z0-9_]*_CLASS)\b(?!\.)/g)]
		.map((m) => m[1] ?? "")
		.filter((name) => !name.endsWith("_COLUMN_CLASS"))
		.map((name) => {
			const value = SHARED_CLASSES[name];
			if (value === undefined) throw new Error(`unresolved class ${name}`);
			return value;
		});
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
	return [...literals, ...shared, ...constants]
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

/** The keys one declaration writes: a shorthand writes several. */
type Expand = (prop: string, value: string) => Array<[string, string]>;

/** The block-axis padding longhands a padding declaration writes. */
const paddingSides: Expand = (prop, value) => {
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
};

/** The width part of a border shorthand (`0 solid`, `1px solid red`). */
function borderShorthandWidth(value: string): string {
	return (
		splitTopLevel(value, /\s/).find((part) =>
			/^(-?[\d.]+(px|rem)?|calc\(.*\)|thin|medium|thick)$/.test(part),
		) ?? "medium"
	);
}

/**
 * The top and bottom border widths a declaration writes, and the custom
 * properties it sets (the `divide-y` widths are `calc()`s of one). Every
 * border here is solid: preflight gives every element `border: 0 solid` and
 * each border utility the `--tw-border-style` it defaults to.
 */
const borderSides: Expand = (prop, value) => {
	if (prop.startsWith("--")) return [[prop, value]];
	const parts = splitTopLevel(value, /\s/);
	switch (prop) {
		case "border":
		case "border-block":
			return [
				["top", borderShorthandWidth(value)],
				["bottom", borderShorthandWidth(value)],
			];
		case "border-top":
		case "border-block-start":
			return [["top", borderShorthandWidth(value)]];
		case "border-bottom":
		case "border-block-end":
			return [["bottom", borderShorthandWidth(value)]];
		case "border-width": {
			const top = parts[0] ?? "";
			return [
				["top", top],
				["bottom", parts[2] ?? top],
			];
		}
		case "border-block-width": {
			const start = parts[0] ?? "";
			return [
				["top", start],
				["bottom", parts[1] ?? start],
			];
		}
		case "border-top-width":
		case "border-block-start-width":
			return [["top", value]];
		case "border-bottom-width":
		case "border-block-end-width":
			return [["bottom", value]];
		default:
			return [];
	}
};

/**
 * A compiled sheet's layer ranking: a layer ranks by its first appearance,
 * block or statement (the compiled sheet declares properties, theme, base,
 * components, utilities, in that order); unlayered rules outrank every layer.
 */
function layerRanker(root: Root): (layer: string | null) => number {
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
	return (layer) =>
		layer === null
			? layerOrder.length
			: layerOrder.indexOf(layer.split(".")[0] ?? "");
}

/**
 * The value of each key `expand` reads off the declarations that win the
 * compiled cascade for `element` at `width`: layer, then specificity, then
 * source order, with the media conditions read at that width.
 */
function cascadeAt(
	root: Root,
	element: Element,
	width: number,
	expand: Expand,
): Record<string, string> {
	const layerRank = layerRanker(root);
	const winners: Record<string, Winner> = {};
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
					return element.matches(part);
				} catch {
					return false;
				}
			});
			if (matched.length === 0) return;
			const spec = matched.map(specificity).sort(compareSpecificity).at(-1) ?? [
				0, 0, 0,
			];
			const rank = layerRank(layer);
			rule.walkDecls((decl) => {
				for (const [key, value] of expand(decl.prop, decl.value)) {
					const current = winners[key];
					const candidate: Winner = {
						layer: rank,
						specificity: spec,
						order,
						value,
					};
					const bySpecificity = current
						? compareSpecificity(candidate.specificity, current.specificity)
						: 0;
					const beats =
						!current ||
						candidate.layer > current.layer ||
						(candidate.layer === current.layer &&
							(bySpecificity > 0 ||
								(bySpecificity === 0 && candidate.order >= current.order)));
					if (beats) winners[key] = candidate;
				}
			});
		});
	};
	visit(root, null);
	return Object.fromEntries(
		Object.entries(winners).map(([key, winner]) => [key, winner.value]),
	);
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
	return WIDTHS.map((width) => {
		const won = cascadeAt(root, cell, width, paddingSides);
		return {
			width,
			top: won.top === undefined ? 0 : lengthPx(won.top, spacing),
			bottom: won.bottom === undefined ? 0 : lengthPx(won.bottom, spacing),
		};
	});
}

/** The initial value of each registered (`@property`) custom property. */
function registeredInitials(root: Root): Record<string, string> {
	const out: Record<string, string> = {};
	root.walkAtRules("property", (at) => {
		at.walkDecls("initial-value", (decl) => {
			out[at.params.trim()] = decl.value;
		});
	});
	return out;
}

/** `value` with every `var()` replaced, innermost first. */
function substituteVars(value: string, vars: Record<string, string>): string {
	let text = value;
	for (let pass = 0; pass < 16; pass += 1) {
		const next = text.replace(
			/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g,
			(_match, name: string, fallback: string | undefined) => {
				const resolved = vars[name] ?? fallback;
				if (resolved === undefined) {
					throw new Error(`unset ${name} in ${value}`);
				}
				return resolved;
			},
		);
		if (next === text) return text;
		text = next;
	}
	throw new Error(`unresolvable var() chain in ${value}`);
}

const BORDER_KEYWORD_PX: Record<string, string> = {
	thin: "1px",
	medium: "3px",
	thick: "5px",
};

/**
 * A border width in px: its `var()`s substituted, then its `calc()`
 * arithmetic (`calc(1px * calc(1 - 0))`) evaluated.
 */
function borderWidthPx(value: string, vars: Record<string, string>): number {
	const expression = substituteVars(value, vars)
		.replace(
			/\b(thin|medium|thick)\b/g,
			(word) => BORDER_KEYWORD_PX[word] ?? word,
		)
		.replace(/calc\(/g, "(");
	const tokens =
		expression.match(/-?[\d.]+(?:px|rem)?|[()*/+]|-(?![\d.])|\S+/g) ?? [];
	let i = 0;
	const primary = (): number => {
		const token = tokens[i];
		i += 1;
		if (token === "(") {
			const inner = sum();
			if (tokens[i] !== ")") throw new Error(`unbalanced: ${value}`);
			i += 1;
			return inner;
		}
		const number = token ? /^(-?[\d.]+)(px|rem)?$/.exec(token) : null;
		if (!number) throw new Error(`unread token ${token} in ${value}`);
		return Number(number[1]) * (number[2] === "rem" ? ROOT_FONT_PX : 1);
	};
	const product = (): number => {
		let result = primary();
		while (tokens[i] === "*" || tokens[i] === "/") {
			const op = tokens[i];
			i += 1;
			const right = primary();
			result = op === "*" ? result * right : result / right;
		}
		return result;
	};
	const sum = (): number => {
		let result = product();
		while (tokens[i] === "+" || tokens[i] === "-") {
			const op = tokens[i];
			i += 1;
			const right = product();
			result = op === "+" ? result + right : result - right;
		}
		return result;
	};
	const result = sum();
	if (i !== tokens.length) throw new Error(`unread tail in ${value}`);
	return result;
}

/** Two adjacent rows of a fixed virtual table's body: `upper` is not its last child. */
function adjacentRows(
	bodyClasses: readonly string[],
	upperClasses: readonly string[],
	lowerClasses: readonly string[],
): [HTMLTableRowElement, HTMLTableRowElement] {
	document.body.replaceChildren();
	const table = document.createElement("table");
	table.className = "grid w-full";
	const body = document.createElement("tbody");
	body.className = bodyClasses.join(" ");
	const upper = document.createElement("tr");
	upper.className = upperClasses.join(" ");
	const lower = document.createElement("tr");
	lower.className = lowerClasses.join(" ");
	body.append(upper, lower);
	table.append(body);
	document.body.append(table);
	return [upper, lower];
}

interface RowLine {
	upper: number;
	lower: number;
	width: number;
	px: number;
}

/**
 * The px of border between each ordered pair of `rows` placed one above the
 * other in a body carrying `bodyClasses`, at each width: the upper row's
 * bottom border plus the lower row's top border, as the compiled cascade
 * resolves them.
 */
async function linesBetweenRows(
	bodyClasses: readonly string[],
	rows: ReadonlyArray<readonly string[]>,
): Promise<RowLine[]> {
	const root = parseCss(
		await compileCandidates([...bodyClasses, ...rows.flat()]),
	);
	const initials = registeredInitials(root);
	const side = (element: Element, width: number, key: "top" | "bottom") => {
		const won = cascadeAt(root, element, width, borderSides);
		const value = won[key];
		if (value === undefined) return 0;
		const own = Object.fromEntries(
			Object.entries(won).filter(([name]) => name.startsWith("--")),
		);
		return borderWidthPx(value, { ...initials, ...own });
	};
	const lines: RowLine[] = [];
	rows.forEach((upperClasses, upper) => {
		rows.forEach((lowerClasses, lower) => {
			const [above, below] = adjacentRows(
				bodyClasses,
				upperClasses,
				lowerClasses,
			);
			for (const width of WIDTHS) {
				lines.push({
					upper,
					lower,
					width,
					px: side(above, width, "bottom") + side(below, width, "top"),
				});
			}
		});
	});
	return lines;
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
			const expressions = tagClassNames(
				readFileSync(join(ROOT, file), "utf8"),
				"td",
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

describe("fixed-height virtual rows: one divider between rows (66.5-24)", () => {
	const PLAIN = VIRTUAL_ROW_CLASS.split(" ");
	const BODY = ["relative", "grid", "divide-y", "divide-border"];

	it(
		"planted negatives: a row's own top border doubles the divider, and no divider reads 0",
		async () => {
			const lines = await linesBetweenRows(BODY, [
				PLAIN,
				[...PLAIN, "border-t", "border-border"],
			]);
			const at = (upper: number, lower: number) =>
				lines
					.filter((line) => line.upper === upper && line.lower === lower)
					.map((line) => line.px);
			// Two plain rows: the divider alone.
			expect(at(0, 0)).toEqual(WIDTHS.map(() => DIVIDER_PX));
			// The 66.5-24 defect: the subtotal's border-t under the divider.
			expect(at(0, 1)).toEqual(WIDTHS.map(() => 2));
			// Its own top border is above it, so the line below it is the divider.
			expect(at(1, 0)).toEqual(WIDTHS.map(() => DIVIDER_PX));
			// A body without divide-y draws nothing: the divider is what was read.
			const bare = await linesBetweenRows(["relative", "grid"], [PLAIN, PLAIN]);
			expect(bare).toHaveLength(4 * WIDTHS.length);
			expect(bare.filter((line) => line.px !== 0)).toEqual([]);
		},
		ENGINE_TIMEOUT_MS,
	);

	it.each(Object.entries(FIXED_ROWS))(
		"%s: every pair of row kinds meets at the divider's 1px",
		async (rowFile, tableFile) => {
			const bodies = tagClassNames(
				readFileSync(join(ROOT, tableFile), "utf8"),
				"tbody",
			);
			expect(bodies).toHaveLength(1);
			const rows = tagClassNames(
				readFileSync(join(ROOT, rowFile), "utf8"),
				"tr",
			).map(expressionClasses);
			expect(rows.length).toBeGreaterThan(0);
			const lines = await linesBetweenRows(
				expressionClasses(bodies[0] ?? ""),
				rows,
			);
			expect(lines).toHaveLength(rows.length * rows.length * WIDTHS.length);
			expect(lines.filter((line) => line.px !== DIVIDER_PX)).toEqual([]);
		},
		ENGINE_TIMEOUT_MS,
	);
});
