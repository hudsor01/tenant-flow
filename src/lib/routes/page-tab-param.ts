import { parseAsStringLiteral } from "nuqs";

/**
 * The Overview / Insights `?tab=` of the properties, leases and maintenance
 * pages, through nuqs (QA 2026-11-28 C-08, API-06): a switch updates the URL
 * shallowly, with no server round trip, where `router.replace` ran a full
 * dynamic navigation of the force-dynamic owner segment per click. Overview,
 * the default, leaves no `?tab=` in the URL; an unknown value reads as it.
 */
const PAGE_TAB_VALUES = ["overview", "insights"] as const;

type PageTab = (typeof PAGE_TAB_VALUES)[number];

export const pageTabParser = parseAsStringLiteral(PAGE_TAB_VALUES)
	.withDefault("overview")
	.withOptions({ scroll: false });

/** Narrows a Tabs `onValueChange` value to a page tab (unknown: Overview). */
export function toPageTab(value: string): PageTab {
	return value === "insights" ? "insights" : "overview";
}
