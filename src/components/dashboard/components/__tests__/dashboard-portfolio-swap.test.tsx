/**
 * Phase 5 Plan 03b — the atomic swap (DT-01/07/08/09).
 *
 * Pins the load-bearing behaviour of the swap:
 *  - Dashboard mounts the vendored <PortfolioDataTable> and NO LONGER renders the
 *    hand-rolled portfolio trio (those imports are gone).
 *  - The grid/table toggle still flows through the trimmed dashboard-store.
 *  - PortfolioPresetMenu collects the live snapshot from the SAME nuqs keys
 *    useClientDataTable writes (occupancy + property + sort + page — NOT a separate
 *    search/q key) and round-trips it through the presets store + back to nuqs.
 *  - Column visibility is sourced from the presets store and survives a remount.
 *
 * The global unit-setup mocks nuqs (reads -> null). This suite drives REAL nuqs
 * via NuqsTestingAdapter so the snapshot collect/apply path is exercised for real.
 */

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KpiBentoRowProps } from "#components/dashboard/components/kpi-helpers";
import { PortfolioPresetMenu } from "#components/dashboard/components/portfolio-preset-menu";
import { Dashboard } from "#components/dashboard/dashboard";
import {
	DASHBOARD_PRESETS_STORAGE_KEY,
	useDashboardPresetsStore,
} from "#stores/dashboard-presets-store";
import { useDashboardStore } from "#stores/dashboard-store";
import type { PropertyPerformanceItem } from "#types/sections/dashboard";

vi.unmock("nuqs");

// `next/dynamic` with `ssr: false` suspends forever in jsdom (no Suspense
// boundary), which would abort the Dashboard render before the portfolio section.
// Resolve it synchronously to the loading skeleton so the rest of the tree mounts.
vi.mock("next/dynamic", () => ({
	__esModule: true,
	default: (_loader: unknown, options?: { loading?: () => ReactNode }) => {
		const Loading = options?.loading;
		return () => (Loading ? <Loading /> : null);
	},
}));

// The collection-rate KPI (55-08) fetches its own data, and this suite renders
// Dashboard without a QueryClientProvider. Stub the tile so the portfolio swap
// stays the subject; its own contract is pinned by
// src/components/ledger/__tests__/collection-rate-kpi.test.tsx.
vi.mock("#components/ledger/collection-rate-kpi", () => ({
	CollectionRateKpi: () => <div data-testid="collection-rate-kpi-stub" />,
}));

const KPI_LOADING: KpiBentoRowProps = {
	isLoading: true,
	stats: null,
	metricTrends: null,
	timeSeries: null,
};

const PROPERTIES: PropertyPerformanceItem[] = [
	{
		id: "p1",
		name: "Maple Court",
		address: "1 Maple Ave",
		totalUnits: 10,
		occupiedUnits: 10,
		monthlyRevenue: 12000,
		openMaintenance: 0,
	},
	{
		id: "p2",
		name: "Birch Flats",
		address: "2 Birch St",
		totalUnits: 8,
		occupiedUnits: 4,
		monthlyRevenue: 6000,
		openMaintenance: 2,
	},
];

let mockLocalStorage: Record<string, string>;

function installLocalStorage() {
	mockLocalStorage = {};
	vi.stubGlobal("localStorage", {
		getItem: vi.fn((key: string) => mockLocalStorage[key] ?? null),
		setItem: vi.fn((key: string, value: string) => {
			mockLocalStorage[key] = value;
		}),
		removeItem: vi.fn((key: string) => {
			delete mockLocalStorage[key];
		}),
		clear: vi.fn(() => {
			mockLocalStorage = {};
		}),
	});
}

function resetStores() {
	localStorage.removeItem(DASHBOARD_PRESETS_STORAGE_KEY);
	useDashboardPresetsStore.setState(
		{ presets: {}, columnVisibility: {} },
		false,
	);
	useDashboardStore.setState({ viewMode: "table" }, false);
}

function withUrl(initial?: string) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return (
			<NuqsTestingAdapter searchParams={initial ?? ""}>
				{children}
			</NuqsTestingAdapter>
		);
	};
}

function renderDashboard(wrapper = withUrl()) {
	return render(
		<Dashboard
			kpiData={KPI_LOADING}
			monthlyRevenue={[]}
			monthlyRevenue6mo={[]}
			units={{ occupied: 14, vacant: 4, total: 18 }}
			propertyPerformance={PROPERTIES}
		/>,
		{ wrapper },
	);
}

beforeEach(() => {
	installLocalStorage();
	resetStores();
	vi.useRealTimers();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("dashboard portfolio swap", () => {
	it("mounts PortfolioDataTable and drops the hand-rolled portfolio trio", async () => {
		renderDashboard();

		// The vendored DataTable renders its column model + toolbar. (jsdom's
		// virtualizer reports a 0px scroll container, so table-mode row text is not
		// rendered — assert on the always-present chrome instead.)
		expect(
			await screen.findByRole("columnheader", { name: /property/i }),
		).toBeInTheDocument();
		expect(
			screen.getByPlaceholderText("Search properties..."),
		).toBeInTheDocument();
		expect(
			screen.getByRole("radiogroup", { name: /view mode/i }),
		).toBeInTheDocument();
		// The preset menu trigger is mounted above the table.
		expect(
			screen.getByRole("button", { name: /^presets$/i }),
		).toBeInTheDocument();
	});

	it("toggles viewMode through the trimmed store (grid renders cards)", async () => {
		const user = userEvent.setup();
		renderDashboard();

		await screen.findByRole("columnheader", { name: /property/i });

		await user.click(screen.getByRole("radio", { name: /grid/i }));

		// Grid view: the table header disappears, cards (full data) render.
		expect(useDashboardStore.getState().viewMode).toBe("grid");
		await waitFor(() => {
			expect(screen.queryByRole("columnheader")).toBeNull();
		});
		expect(screen.getByText("Maple Court")).toBeInTheDocument();
		expect(screen.getByText("Birch Flats")).toBeInTheDocument();
	});

	it("save preset captures the live nuqs snapshot (occupancy + property + sort + page)", async () => {
		const user = userEvent.setup();
		// Seed the URL with a full view: occupancy filter, property search, sort, page.
		const wrapper = withUrl(
			"?occupancy=occupied&property=maple&sort=" +
				encodeURIComponent('[{"id":"rent","desc":true}]') +
				"&page=2",
		);
		render(<PortfolioPresetMenu />, { wrapper });
		// Visibility lives in the presets store (D-3), not the URL. The mounted
		// menu subscribes to the store, so the write re-renders it.
		act(() => {
			useDashboardPresetsStore.getState().setColumnVisibility({
				maintenance: false,
			});
		});

		await user.click(screen.getByRole("button", { name: /^presets$/i }));
		// The name field is in the dialog the menu's "Save current view…" item
		// opens (a menu holds only menu items).
		await user.click(
			await screen.findByRole("menuitem", { name: "Save current view…" }),
		);
		await user.type(
			await screen.findByRole("textbox", { name: "Preset name" }),
			"Active high rent",
		);
		await user.click(screen.getByRole("button", { name: /save preset/i }));
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

		const preset =
			useDashboardPresetsStore.getState().presets["Active high rent"];
		expect(preset).toBeDefined();
		expect(preset?.filters.occupancy).toEqual(["occupied"]);
		expect(preset?.filters.property).toBe("maple");
		expect(preset?.sort).toEqual([{ id: "rent", desc: true }]);
		expect(preset?.page).toBe(2);
		expect(preset?.columnVisibility).toEqual({ maintenance: false });
	});

	it("apply preset restores nuqs filter/sort/page + presets-store visibility", async () => {
		const user = userEvent.setup();
		// Start from a clean URL; the preset carries the state to restore.
		useDashboardPresetsStore.getState().savePreset("Vacant view", {
			filters: { occupancy: ["vacant"], property: "birch" },
			sort: [{ id: "units", desc: false }],
			columnVisibility: { rent: false },
			page: 3,
		});

		function Probe() {
			return (
				<>
					<PortfolioPresetMenu />
					<UrlReadout />
				</>
			);
		}
		render(<Probe />, { wrapper: withUrl() });

		await user.click(screen.getByRole("button", { name: /^presets$/i }));
		await user.click(await screen.findByText("Vacant view"));

		await waitFor(() => {
			expect(screen.getByTestId("url-status").textContent).toBe("vacant");
		});
		expect(screen.getByTestId("url-property").textContent).toBe("birch");
		expect(screen.getByTestId("url-sort").textContent).toContain("units");
		expect(screen.getByTestId("url-page").textContent).toBe("3");
		expect(useDashboardPresetsStore.getState().columnVisibility).toEqual({
			rent: false,
		});
	});

	// The stored sort is a plain SortingState, and nuqs hands a written value
	// to the table without the parser's id check: a preset sorted by the old
	// Lease Status column wrote `status` into the URL, and the table dropped it
	// and rendered unsorted (cycle 2, F49). Only a column the table has is
	// applied.
	it("applies a preset's sort only on columns the table has", async () => {
		const user = userEvent.setup();
		useDashboardPresetsStore.getState().savePreset("Old status sort", {
			filters: {},
			sort: [
				{ id: "status", desc: false },
				{ id: "rent", desc: true },
			],
			columnVisibility: {},
			page: 1,
		});
		const sorts: Array<string | null> = [];
		render(<PortfolioPresetMenu />, {
			wrapper: ({ children }: { children: ReactNode }) => (
				<NuqsTestingAdapter
					onUrlUpdate={(event) => sorts.push(event.searchParams.get("sort"))}
				>
					{children}
				</NuqsTestingAdapter>
			),
		});

		await user.click(screen.getByRole("button", { name: /^presets$/i }));
		await user.click(await screen.findByText("Old status sort"));

		await waitFor(() => {
			expect(sorts.at(-1)).toBe('[{"id":"rent","desc":true}]');
		});
		expect(sorts.join(" ")).not.toContain("status");
	});

	it("apply preset RE-FILTERS the live table, not just the URL (multi-word property + occupancy)", async () => {
		const user = userEvent.setup();
		// Render in grid mode so the cards expose table.getRowModel().rows directly.
		useDashboardStore.setState({ viewMode: "grid" }, false);
		// A preset whose MULTI-WORD property search + occupancy narrows to one row.
		// "maple court" must stay one string (the FIX-1 regression) and match only
		// Maple Court; occupancy=occupied also excludes the partly vacant Birch
		// Flats (4 of 8 units let).
		useDashboardPresetsStore.getState().savePreset("Active maple", {
			filters: { occupancy: ["occupied"], property: "maple court" },
			sort: [{ id: "property", desc: false }],
			columnVisibility: {},
			page: 1,
		});

		renderDashboard();
		await screen.findByText("Maple Court");
		// Unfiltered grid shows both properties at first.
		expect(screen.getByText("Birch Flats")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /^presets$/i }));
		await user.click(await screen.findByText("Active maple"));

		// The table actually re-filters: Birch Flats drops, Maple Court remains.
		await waitFor(() => {
			expect(screen.queryByText("Birch Flats")).toBeNull();
		});
		expect(screen.getByText("Maple Court")).toBeInTheDocument();
	});

	it("refresh round-trip: save a full view, remount from a clean URL, apply, FILTERED ROWS match", async () => {
		const user = userEvent.setup();
		useDashboardStore.setState({ viewMode: "grid" }, false);

		// Save a FULL view preset: multi-word property + occupancy + sort + page.
		useDashboardPresetsStore.getState().savePreset("Saved full view", {
			filters: { occupancy: ["occupied"], property: "maple court" },
			sort: [{ id: "rent", desc: true }],
			columnVisibility: {},
			page: 1,
		});

		// First mount, then unmount (simulates a refresh / fresh navigation).
		const { unmount } = renderDashboard();
		await screen.findByText("Maple Court");
		unmount();

		// Remount from a CLEAN URL (no params) — the preset carries the state.
		renderDashboard(withUrl());
		await screen.findByText("Maple Court");
		// Clean URL -> unfiltered -> both visible before apply.
		expect(screen.getByText("Birch Flats")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /^presets$/i }));
		await user.click(await screen.findByText("Saved full view"));

		// Applying the saved view re-filters the freshly mounted table: the
		// multi-word property + occupancy narrow the FILTERED ROWS to Maple Court.
		await waitFor(() => {
			expect(screen.queryByText("Birch Flats")).toBeNull();
		});
		expect(screen.getByText("Maple Court")).toBeInTheDocument();
	});

	it("deletes a saved preset via its delete menu item (store deletePreset wired through the UI)", async () => {
		const user = userEvent.setup();
		// Seed two presets so we can assert the clicked one is removed and the other
		// survives (not a wholesale clear).
		useDashboardPresetsStore.getState().savePreset("Keep me", {
			filters: { occupancy: ["occupied"] },
			sort: [],
			columnVisibility: {},
			page: 1,
		});
		useDashboardPresetsStore.getState().savePreset("Delete me", {
			filters: { occupancy: ["vacant"] },
			sort: [],
			columnVisibility: {},
			page: 1,
		});

		render(<PortfolioPresetMenu />, { wrapper: withUrl() });

		await user.click(screen.getByRole("button", { name: /^presets$/i }));
		// Both presets listed.
		expect(await screen.findByText("Keep me")).toBeInTheDocument();
		expect(screen.getByText("Delete me")).toBeInTheDocument();

		// Click "Delete me"'s delete item (each preset row holds an apply item and
		// a "Delete preset {name}" item).
		await user.click(
			screen.getByRole("menuitem", { name: /delete preset delete me/i }),
		);

		// The preset is gone from BOTH the store and the rendered list; the sibling
		// preset remains.
		await waitFor(() => {
			expect(
				useDashboardPresetsStore.getState().presets["Delete me"],
			).toBeUndefined();
		});
		expect(screen.queryByText("Delete me")).toBeNull();
		expect(
			useDashboardPresetsStore.getState().presets["Keep me"],
		).toBeDefined();
		expect(screen.getByText("Keep me")).toBeInTheDocument();
	});

	it("sources column visibility from the presets store and persists across remount", async () => {
		const user = userEvent.setup();
		const { unmount } = renderDashboard();
		await screen.findByRole("columnheader", { name: /property/i });

		// Maintenance column is visible at first.
		expect(
			screen.getByRole("columnheader", { name: /maintenance/i }),
		).toBeInTheDocument();

		// Hide it via the table's view-options menu -> writes to presets store.
		await user.click(screen.getByRole("combobox", { name: /^view columns$/i }));
		await user.click(
			await screen.findByRole("option", { name: /maintenance/i }),
		);

		await waitFor(() => {
			expect(
				useDashboardPresetsStore.getState().columnVisibility.maintenance,
			).toBe(false);
		});
		unmount();

		// Remount: the hidden column stays hidden (sourced from the persist store).
		renderDashboard();
		await screen.findByRole("columnheader", { name: /property/i });
		expect(
			screen.queryByRole("columnheader", { name: /maintenance/i }),
		).toBeNull();
	});

	it("hides no column for a stored visibility of the removed tenants column", async () => {
		// A view saved while the table had its "Tenants" column (66.2-39 removed
		// it) keeps `tenant: false`: it names no column, so every column shows.
		useDashboardPresetsStore.getState().setColumnVisibility({ tenant: false });
		renderDashboard();
		await screen.findByRole("columnheader", { name: /property/i });
		const headers = screen
			.getAllByRole("columnheader")
			.map((th) => th.textContent?.trim());
		for (const name of [
			"Property",
			"Units",
			"Occupancy",
			"Scheduled Rent",
			"Maintenance",
		]) {
			expect(
				headers.some((h) => h?.includes(name)),
				name,
			).toBe(true);
		}
		expect(headers.some((h) => /tenants/i.test(h ?? ""))).toBe(false);
	});
});

// D-10: the inline PropertyPerformance -> PortfolioRow transform in dashboard.tsx
// (occupied/total units -> the units cell and the occupancy chip). Grid mode
// renders the FULL derived row. The chip read a "Lease Status" invented from
// the occupancy rate (100% Active, 80% or more Expiring, else Vacant); it
// states the row's own occupancy. A "Tenants" cell repeated the occupied units
// as "N tenants" ("1 tenants"), no tenant record behind it; it went (66.2-39).
const TRANSFORM_PROPERTIES: PropertyPerformanceItem[] = [
	{
		// 4 of 4 units -> "Occupied"; units "4/4".
		id: "active-full",
		name: "Active Full",
		address: "100 Full Ave",
		totalUnits: 4,
		occupiedUnits: 4,
		monthlyRevenue: 8000,
		openMaintenance: 0,
	},
	{
		// 5 of 6 units (83%, in the old "Expiring" band of 80% or more) ->
		// "Partly vacant"; units "5/6".
		id: "expiring-partial",
		name: "Expiring Partial",
		address: "85 Boundary Rd",
		totalUnits: 6,
		occupiedUnits: 5,
		monthlyRevenue: 5000,
		openMaintenance: 0,
	},
	{
		// 0 of 4 units -> "Vacant"; units "0/4".
		id: "vacant-empty",
		name: "Vacant Empty",
		address: "0 Empty St",
		totalUnits: 4,
		occupiedUnits: 0,
		monthlyRevenue: 0,
		openMaintenance: 0,
	},
];

describe("dashboard portfolio D-10 transform (units -> the units cell and occupancy)", () => {
	function renderTransformDashboard(wrapper = withUrl()) {
		return render(
			<Dashboard
				kpiData={KPI_LOADING}
				monthlyRevenue={[]}
				monthlyRevenue6mo={[]}
				units={{ occupied: 5, vacant: 5, total: 10 }}
				propertyPerformance={TRANSFORM_PROPERTIES}
			/>,
			{ wrapper },
		);
	}

	it("derives occupancy from the units, and counts no tenants (grid exposes full row)", async () => {
		// Grid mode renders the full derived row (occupancy chip + units cell).
		useDashboardStore.setState({ viewMode: "grid" }, false);
		renderTransformDashboard();

		const activeCard = (await screen.findByText("Active Full")).closest(
			"div.border",
		) as HTMLElement;
		const expiringCard = screen
			.getByText("Expiring Partial")
			.closest("div.border") as HTMLElement;
		const vacantCard = screen
			.getByText("Vacant Empty")
			.closest("div.border") as HTMLElement;
		expect(activeCard).not.toBeNull();
		expect(expiringCard).not.toBeNull();
		expect(vacantCard).not.toBeNull();

		// 4 of 4 -> chip "Occupied"; units "4/4".
		const { getByText: getInActive } = within(activeCard);
		expect(getInActive("Occupied")).toBeInTheDocument();
		expect(getInActive("4/4")).toBeInTheDocument();

		// 5 of 6 -> chip "Partly vacant", never a lease state ("Expiring") the
		// row has no lease date for.
		const { getByText: getInExpiring, queryByText: queryExpiringTenant } =
			within(expiringCard);
		expect(getInExpiring("Partly vacant")).toBeInTheDocument();
		expect(queryExpiringTenant("Expiring")).toBeNull();
		expect(getInExpiring("5/6")).toBeInTheDocument();

		// 0 of 4 -> chip "Vacant"; units "0/4".
		const { getByText: getInVacant } = within(vacantCard);
		expect(getInVacant("Vacant")).toBeInTheDocument();
		expect(getInVacant("0/4")).toBeInTheDocument();

		// No card counts tenants: the units cell is the row's count.
		for (const card of [activeCard, expiringCard, vacantCard]) {
			expect(card.textContent ?? "").not.toMatch(/tenants?/i);
		}
	});
});

// Reads the live nuqs params with the SAME parsers the menu uses, so the test
// asserts against the real URL round-trip rather than the menu's internals.
import {
	parseAsArrayOf,
	parseAsInteger,
	parseAsString,
	useQueryStates,
} from "nuqs";
import { getSortingStateParser } from "#lib/parsers";

function UrlReadout() {
	const [state] = useQueryStates({
		page: parseAsInteger.withDefault(1),
		sort: getSortingStateParser([
			"property",
			"units",
			"occupancy",
			"rent",
		]).withDefault([]),
		occupancy: parseAsArrayOf(parseAsString, ","),
		property: parseAsString,
	});
	return (
		<div>
			<span data-testid="url-status">{(state.occupancy ?? []).join(",")}</span>
			<span data-testid="url-property">{state.property ?? ""}</span>
			<span data-testid="url-sort">{JSON.stringify(state.sort)}</span>
			<span data-testid="url-page">{String(state.page)}</span>
		</div>
	);
}
