// Writes a document's <style> rules onto its elements.
//
// The PDF service (Stirling-PDF) sanitizes the HTML it is given: it deletes
// <style> blocks and the <body> tag, and keeps `style` attributes. It also
// drops `display`, so grid and flex layouts never print: use a table.
//
// This covers the CSS this repo's documents use: tag, class and descendant
// selectors in plain rules (no @media, no combinators, no pseudo-classes).
// `unsupportedSelectors` names the rest, and
// supabase/functions/__tests__/inline-styles.test.ts holds every document to none.
//
// Import-free and Deno-free: the unit suite imports it.

interface Compound {
	tag: string;
	classes: string[];
}

interface Rule {
	selector: Compound[];
	specificity: number;
	declarations: [string, string][];
}

interface OpenElement {
	tag: string;
	classes: string[];
}

const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const TAG = /<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
const COMPOUND = /^([a-z][a-z0-9]*)?((?:\.[\w-]+)*)$/i;
const VOID_TAGS = new Set(["br", "col", "hr", "img", "input", "link", "meta"]);

function parseSelector(text: string): Compound[] | null {
	const compounds: Compound[] = [];
	for (const part of text.split(/\s+/)) {
		const match = COMPOUND.exec(part);
		if (!match || part === "") return null;
		compounds.push({
			tag: (match[1] ?? "").toLowerCase(),
			classes: (match[2] ?? "").split(".").filter(Boolean),
		});
	}
	return compounds;
}

function parseDeclarations(text: string): [string, string][] {
	return text.split(";").flatMap((part): [string, string][] => {
		const colon = part.indexOf(":");
		if (colon < 0) return [];
		const name = part.slice(0, colon).trim().toLowerCase();
		const value = part.slice(colon + 1).trim();
		return name && value ? [[name, value]] : [];
	});
}

function parseStyles(html: string): { rules: Rule[]; unsupported: string[] } {
	const css = [...html.matchAll(STYLE_BLOCK)]
		.map((match) => match[1] ?? "")
		.join("\n")
		.replace(/\/\*[\s\S]*?\*\//g, "");
	const rules: Rule[] = [];
	const unsupported: string[] = [];
	for (const [, selectors = "", body = ""] of css.matchAll(
		/([^{}]+)\{([^{}]*)\}/g,
	)) {
		const declarations = parseDeclarations(body);
		for (const text of selectors.split(",").map((part) => part.trim())) {
			const selector = parseSelector(text);
			if (!selector) {
				unsupported.push(text);
				continue;
			}
			const specificity = selector.reduce(
				(sum, part) => sum + part.classes.length * 100 + (part.tag ? 1 : 0),
				0,
			);
			rules.push({ selector, specificity, declarations });
		}
	}
	// Stable, so equal rules keep the order they were written in.
	rules.sort((a, b) => a.specificity - b.specificity);
	return { rules, unsupported };
}

/** The selectors in a document's <style> blocks that would be left out. */
export function unsupportedSelectors(html: string): string[] {
	return parseStyles(html).unsupported;
}

function matchesElement(part: Compound, element: OpenElement): boolean {
	return (
		(part.tag === "" || part.tag === element.tag) &&
		part.classes.every((name) => element.classes.includes(name))
	);
}

/** Whether `selector` matches the last element of `path`. */
function matchesPath(selector: Compound[], path: OpenElement[]): boolean {
	const target = path.at(-1);
	const own = selector.at(-1);
	if (!target || !own || !matchesElement(own, target)) return false;
	let index = path.length - 2;
	for (const part of selector.slice(0, -1).reverse()) {
		let ancestor = path[index];
		while (ancestor && !matchesElement(part, ancestor)) {
			index -= 1;
			ancestor = path[index];
		}
		if (!ancestor) return false;
		index -= 1;
	}
	return true;
}

function attribute(attributes: string, name: string): string {
	const match = new RegExp(
		`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
		"i",
	).exec(attributes);
	return match?.[1] ?? match?.[2] ?? "";
}

function styleFor(rules: Rule[], path: OpenElement[], own: string): string {
	const merged = new Map<string, string>();
	const apply = (declarations: [string, string][]) => {
		for (const [name, value] of declarations) {
			// Re-added, so a later longhand still follows an earlier shorthand.
			merged.delete(name);
			merged.set(name, value);
		}
	};
	for (const rule of rules)
		if (matchesPath(rule.selector, path)) apply(rule.declarations);
	apply(parseDeclarations(own));
	return [...merged].map(([name, value]) => `${name}: ${value}`).join("; ");
}

/**
 * The document with its <style> rules on its elements. The body's rules go on
 * a <div> inside it, less its margin: the printed page has its own. The <style>
 * blocks stay: the service deletes them, and this is not a sanitizer.
 */
export function inlineStyles(html: string): string {
	const { rules } = parseStyles(html);
	const path: OpenElement[] = [];
	return html.replace(
		TAG,
		(
			source: string,
			closing: string,
			name: string,
			attributes: string,
		): string => {
			const tag = name.toLowerCase();
			if (closing) {
				const open = path.map((element) => element.tag).lastIndexOf(tag);
				if (open >= 0) path.length = open;
				return tag === "body" ? `</div>${source}` : source;
			}
			const element = {
				tag,
				classes: attribute(attributes, "class").split(/\s+/).filter(Boolean),
			};
			path.push(element);
			const style = styleFor(rules, path, attribute(attributes, "style"));
			if (VOID_TAGS.has(tag) || attributes.trimEnd().endsWith("/"))
				path.pop();
			if (tag === "body") {
				const kept = parseDeclarations(style)
					.filter(([property]) => property !== "margin")
					.map(([property, value]) => `${property}: ${value}`)
					.join("; ");
				return `${source}<div style="${kept.replaceAll('"', "'")}">`;
			}
			if (!style) return source;
			const rest = attributes.replace(
				/\s*(?<![\w-])style\s*=\s*(?:"[^"]*"|'[^']*')/i,
				"",
			);
			return `<${name} style="${style.replaceAll('"', "'")}"${rest}>`;
		},
	);
}
