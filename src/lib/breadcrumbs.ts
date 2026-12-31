import type { BreadcrumbItem } from "#components/ui/breadcrumb";

// Map of route segments to readable labels. Every static segment of an owner
// page is here (or in NON_ROUTABLE_SEGMENTS): a segment the map does not name is
// a record id, labelled from the crumb before it, never with the URL's own
// text. Anyone can link an owner to `/tenants/<any text>`, which matches
// `tenants/[id]`, and a crumb that echoed the segment put that text in the
// shell header. `breadcrumbs.test.ts` holds the map to the (owner) page tree.
const LABEL_MAP: Record<string, string> = {
	// Owner dashboard routes
	dashboard: "Dashboard",
	properties: "Properties",
	tenants: "Tenants",
	units: "Units",
	leases: "Leases",
	// Phase 66 (APPLY-03): the owner review queue, not the `rental-application`
	// document template below, which is a different segment entirely.
	applications: "Applications",
	maintenance: "Maintenance",
	analytics: "Analytics",
	financial: "Financial",
	reports: "Reports",
	settings: "Settings",
	edit: "Edit",
	turnover: "Turnover",
	inspections: "Inspections",
	notifications: "Notifications",
	profile: "Profile",
	vendors: "Vendors",
	"rent-roll": "Rent Roll",
	sample: "Sample",
	"bank-import": "Bank Import",
	import: "Import a Spreadsheet",
	feedback: "Share feedback",

	// Billing routes
	billing: "Billing",
	plans: "Plans",
	checkout: "Checkout",
	success: "Success",
	cancel: "Cancel",

	// Analytics sub-routes
	overview: "Overview",
	"property-performance": "Property Performance",
	occupancy: "Occupancy",

	// Reports hub sub-routes (D-29: the statements + exports live under /reports;
	// `analytics` and `financial` above stay because /analytics/financial is a
	// live destination, not a legacy URL)
	"income-statement": "Income Statement",
	"cash-flow": "Cash Flow",
	"balance-sheet": "Balance Sheet",
	expenses: "Expenses",
	"tax-documents": "Tax Documents",
	"schedule-e": "Schedule E",
	"year-end": "Year-End",

	// Documents routes
	documents: "Documents",
	"lease-template": "Lease Template",
	generate: "Generate",

	// Documents sub-routes (Phase 65, DOCS-01)
	//
	// `templates` is deliberately ABSENT. src/app/(owner)/documents/templates/
	// has no page.tsx, so it is a NON_ROUTABLE_SEGMENTS entry below, labelled by
	// capitalizing that constant ("Templates"); an entry here would make the map
	// appear to bless a dead route. This is a deliberate one-entry deviation
	// from D-07's literal six, pinned by a two-sided guard in
	// breadcrumbs.test.ts so it is revisited if that route ever ships.
	vault: "Vault",
	"rental-application": "Rental Application",
	"property-inspection": "Property Inspection",
	"maintenance-request": "Maintenance Request",
	"tenant-notice": "Tenant Notice",

	// Help and search
	help: "Get Help",
	search: "Search",
};

// One record of each collection segment, for the crumbs that name a record
// (D-03, D-06): `/tenants/<id>` reads "Tenant Details" and `/tenants/new`
// "New Tenant", where they read "Tenants Details" and "Create New". A
// segment absent here gives the bare "Details" / "New".
const SINGULAR_LABELS: Readonly<Record<string, string>> = {
	properties: "Property",
	tenants: "Tenant",
	units: "Unit",
	leases: "Lease",
	maintenance: "Maintenance Request",
	inspections: "Inspection",
	applications: "Application",
	vendors: "Vendor",
	expenses: "Expense",
	documents: "Document",
};

// Whole paths whose crumb differs from their last segment's label. The
// `expenses` segment is the Expenses page at /expenses, while the report at
// /reports/expenses is the Expense Report (66.4 C-7: the sidebar names them
// apart, so the crumb does too).
const PATH_LABEL_MAP: Readonly<Record<string, string>> = {
	"/reports/expenses": "Expense Report",
};

function singularOf(segment: string | undefined): string | undefined {
	return segment !== undefined && Object.hasOwn(SINGULAR_LABELS, segment)
		? SINGULAR_LABELS[segment]
		: undefined;
}

// Segments that are real URL path components but have no page.tsx behind them.
// Each is labelled by capitalizing it: a constant here, not text from the URL.
//
// `app-shell-header.tsx` renders every middle crumb as `crumb.href ? <Link> :
// <span>`, so an empty href is the supported "present but not navigable"
// signal. Without this, /documents/templates/<slug> offers a one-click trip to
// a hard 404. Phase 65's Band 3 is the first surface in the app to link the
// four printable templates at all, so it is also the first phase in which that
// crumb is reachable — the dead crumb predates DOCS-01, its reachability does
// not. Delete the entry if and when templates/page.tsx ships.
const NON_ROUTABLE_SEGMENTS = new Set(["templates"]);

/**
 * Generates breadcrumb items from a URL pathname
 *
 * @param pathname - The URL pathname (e.g., '/properties/123/edit')
 * @returns Array of breadcrumb items with href and label
 *
 * @example
 * generateBreadcrumbs('/properties/123/edit')
 * // [{ href: '/properties', label: 'Properties' },
 * //  { href: '/properties/123', label: 'Property Details' },
 * //  { href: '/properties/123/edit', label: 'Edit' }]
 */
export function generateBreadcrumbs(pathname: string): BreadcrumbItem[] {
	const segments = pathname.split("/").filter(Boolean);
	let currentPath = "";
	const breadcrumbs: BreadcrumbItem[] = [];

	segments.forEach((segment, index) => {
		currentPath += `/${segment}`;

		// `Object.hasOwn`, not a bare index read. LABEL_MAP is a plain object
		// literal, so it carries Object.prototype, and this function is called with
		// raw URL segments. `/properties/__proto__` matches `properties/[id]`, and
		// a bare read would resolve `Object.prototype` — an object returned from a
		// `: string` slot, which React then refuses to render as a child ("Objects
		// are not valid as a React child"), taking down the shell header on a
		// crafted URL. `constructor` and `toString` resolve to functions the same
		// way. Same defect class as `categoryLabel` in `recent-documents-panel.tsx`;
		// fixed in both rather than one at a time.
		const mapped = Object.hasOwn(PATH_LABEL_MAP, currentPath)
			? PATH_LABEL_MAP[currentPath]
			: Object.hasOwn(LABEL_MAP, segment)
				? LABEL_MAP[segment]
				: undefined;
		const singular = singularOf(segments[index - 1]);
		if (segment === "new") {
			// A create page: "New Tenant", or "New" under a segment with no
			// singular.
			breadcrumbs.push({
				href: currentPath,
				label: singular ? `New ${singular}` : "New",
			});
		} else if (mapped !== undefined) {
			breadcrumbs.push({ href: currentPath, label: mapped });
		} else if (NON_ROUTABLE_SEGMENTS.has(segment)) {
			breadcrumbs.push({
				href: "",
				label: segment.charAt(0).toUpperCase() + segment.slice(1),
			});
		} else {
			// A record id (a UUID, or whatever text a link put in a `[id]` segment):
			// one record of the collection before it + "Details", never the
			// segment itself.
			breadcrumbs.push({
				href: currentPath,
				label: singular ? `${singular} Details` : "Details",
			});
		}
	});

	return breadcrumbs;
}
