/**
 * A selected value too long for its SelectTrigger ends in an ellipsis (66.4-22).
 *
 * THE DEFECT. The Chrome check of /expenses read the "Filter by property"
 * trigger at 218px: its value span stood 170px wide holding 176px of text,
 * so "QA Maple Court Apartments" showed as "QA Maple Court Apartment", cut
 * mid-word with no ellipsis. The trigger gave its children
 * `line-clamp-1 flex items-center gap-2`: `display: flex` replaced the
 * `-webkit-box` the clamp needs, and the text became an anonymous flex item,
 * which `text-overflow` never reaches, so the span only clipped. Every Select
 * shares the trigger, so any value wider than its trigger clipped the same
 * way. The trigger's children are now `truncate`: each is a flex item of the
 * trigger, so it is blockified, and a block's overflowing line ends in an
 * ellipsis.
 *
 * HOW IT IS READ. jsdom lays nothing out, so the trigger's classes are
 * compiled by the project's Tailwind and the base (unconditional)
 * `@layer utilities` declarations whose selector matches the value span are
 * resolved, as `overlay-content-bounds.test.tsx` resolves the trigger's cap.
 */

import { render, screen } from "@testing-library/react";
import type { AtRule, Container, Rule } from "postcss";
import { describe, expect, it } from "vitest";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { compileCandidates, parseCss } from "#test/utils/tailwind-engine";

const ENGINE_TIMEOUT_MS = 60_000;
const LONG_NAME = "QA Maple Court Apartments";

/** The unconditional utility declarations `classes` give `element`. */
async function utilityRules(
	classes: readonly string[],
	element: Element,
): Promise<Map<string, string>> {
	const root = parseCss(await compileCandidates(classes));
	const out = new Map<string, string>();
	const visitRules = (container: Container, conditional: boolean) => {
		container.each((node) => {
			if (node.type === "atrule") {
				const at = node as AtRule;
				visitRules(at, conditional || at.name !== "layer");
				return;
			}
			if (node.type !== "rule" || conditional) return;
			const rule = node as Rule;
			let matches = false;
			try {
				matches = element.matches(rule.selector);
			} catch {
				matches = false;
			}
			if (!matches) return;
			rule.walkDecls((decl) => {
				out.set(decl.prop, decl.value);
			});
		});
	};
	root.each((node) => {
		if (
			node.type === "atrule" &&
			(node as AtRule).name === "layer" &&
			(node as AtRule).params === "utilities"
		) {
			visitRules(node as AtRule, false);
		}
	});
	return out;
}

describe("SelectTrigger's value", () => {
	it(
		"ends a value wider than the trigger in an ellipsis",
		async () => {
			render(
				<Select value="maple">
					<SelectTrigger aria-label="Filter by property">
						<SelectValue placeholder="All properties" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="maple">{LONG_NAME}</SelectItem>
					</SelectContent>
				</Select>,
			);
			const trigger = screen.getByRole("combobox", {
				name: "Filter by property",
			});
			const value = trigger.querySelector('[data-slot="select-value"]');
			if (!value) throw new Error("the value span expected");
			expect(value).toHaveTextContent(LONG_NAME);
			expect(value.parentElement).toBe(trigger);

			const classes = [...trigger.classList];
			// The trigger is a flex container, so the span is a blockified flex
			// item: a block box, whose overflowing line text-overflow ends.
			const triggerRules = await utilityRules(classes, trigger);
			expect(triggerRules.get("display")).toBe("flex");

			const valueRules = await utilityRules(classes, value);
			expect(valueRules.get("overflow")).toBe("hidden");
			expect(valueRules.get("text-overflow")).toBe("ellipsis");
			expect(valueRules.get("white-space")).toBe("nowrap");
			// A display of its own (flex, -webkit-box) would leave the text an
			// anonymous flex item or a clamped box, which only clips.
			expect(valueRules.has("display")).toBe(false);
		},
		ENGINE_TIMEOUT_MS,
	);
});
