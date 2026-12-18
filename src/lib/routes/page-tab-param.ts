import { parseAsString, parseAsStringLiteral } from "nuqs";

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

/**
 * The Expenses / Recurring `?tab=` of the /expenses page (66.4 UI-02), shallow
 * like the parser above. Expenses, the default, leaves no `?tab=` in the URL;
 * an unknown value reads as it.
 */
const EXPENSES_TAB_VALUES = ["expenses", "recurring"] as const;

type ExpensesTab = (typeof EXPENSES_TAB_VALUES)[number];

export const expensesTabParser = parseAsStringLiteral(EXPENSES_TAB_VALUES)
	.withDefault("expenses")
	.withOptions({ scroll: false });

/** Narrows a Tabs `onValueChange` value to an expenses tab (unknown: Expenses). */
export function toExpensesTab(value: string): ExpensesTab {
	return value === "recurring" ? "recurring" : "expenses";
}

/**
 * The Details / Ledger / Timeline / Terms `?tab=` of the lease detail page
 * (66.5 D-10a), shallow like the parsers above. The rent roll's unit and
 * Start tracking links, the rent_late notification's action URL and the
 * late-rent alert email's Open the ledger button all land on `?tab=ledger`.
 * Details, the default, leaves no `?tab=` in the URL; an unknown value reads
 * as it.
 */
const LEASE_DETAIL_TAB_VALUES = [
	"details",
	"ledger",
	"timeline",
	"terms",
] as const;

type LeaseDetailTab = (typeof LEASE_DETAIL_TAB_VALUES)[number];

export const leaseDetailTabParser = parseAsStringLiteral(
	LEASE_DETAIL_TAB_VALUES,
)
	.withDefault("details")
	.withOptions({ scroll: false });

/** Narrows a Tabs `onValueChange` value to a lease detail tab (unknown: Details). */
export function toLeaseDetailTab(value: string): LeaseDetailTab {
	return value === "ledger" || value === "timeline" || value === "terms"
		? value
		: "details";
}

/**
 * The rent roll's `?month=YYYY-MM` (66.5 D-06, UI-02). Each pick is pushed
 * onto history, so Back steps back through the months the owner viewed, and
 * the page keeps its scroll. The raw text is read here: the page validates it
 * against the owner's today and the earliest ledger month, drops anything
 * malformed, future or before the floor with `history: "replace"`, and
 * leaves no param for the current month.
 */
export const rentRollMonthParser = parseAsString.withOptions({
	history: "push",
	scroll: false,
});
