/**
 * @vitest-environment jsdom
 * The maintenance insights' status card (get_maintenance_analytics'
 * by_status, 66.2-39 fix round 3, cycle 2, F31 and F32).
 *
 * The PR showed each row's status through its label ("In Progress") but the
 * column still filtered on the stored slug, so typing the visible "In
 * Progress" into "Search status..." hid that row ("in_progress" does not
 * contain "in progress"); and once the PR named the column Status, the card
 * still said "Category analysis" and "Request counts by category" over it.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { type ReactNode, Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import type { MaintenanceInsightsPageData } from "#types/analytics-page-data";

vi.unmock("nuqs");

const { maintenanceDays, pageData } = vi.hoisted(() => ({
	/** The day each maintenancePageData call was given. */
	maintenanceDays: [] as string[],
	pageData: {
		current: {
			categoryBreakdown: [
				{ category: "open", count: 2 },
				{ category: "in_progress", count: 3 },
				{ category: "on_hold", count: 1 },
			],
			costs: null,
			costBreakdown: [],
			trends: null,
		} as MaintenanceInsightsPageData,
	},
}));
vi.mock("#hooks/api/use-analytics", () => ({
	analyticsQueries: {
		maintenancePageData: (today: string) => {
			maintenanceDays.push(today);
			return {
				queryKey: ["analytics", "maintenance", "status-card-test"],
				queryFn: async () => pageData.current,
			};
		},
	},
}));

import { MaintenanceInsightsSection } from "#components/analytics/maintenance-insights-section";

function Wrapper({ children }: { children: ReactNode }) {
	return (
		<NuqsTestingAdapter hasMemory>
			<Suspense fallback={null}>{children}</Suspense>
		</NuqsTestingAdapter>
	);
}

async function statusCard() {
	const search = await screen.findByPlaceholderText("Search status...");
	return search.closest(".bg-card") as HTMLElement;
}

describe("the maintenance insights' status card", () => {
	it("finds a status by the label it shows", async () => {
		render(<MaintenanceInsightsSection />, { wrapper: Wrapper });
		const card = await statusCard();
		// The filtered rows queue the table's page reset on a microtask; the
		// async act runs it before the assertions.
		await act(async () => {
			fireEvent.change(within(card).getByPlaceholderText("Search status..."), {
				target: { value: "In Progress" },
			});
		});
		const rows = within(card).getAllByRole("row").slice(1);
		expect(rows.map((row) => row.textContent)).toEqual(["In Progress3"]);
	});

	it("names its rows by status, never by category", async () => {
		render(<MaintenanceInsightsSection />, { wrapper: Wrapper });
		const card = await statusCard();
		expect(
			within(card).getByRole("heading", { name: "Requests by status" }),
		).toBeInTheDocument();
		expect(
			within(card).getByText("Request counts by status"),
		).toBeInTheDocument();
		expect(card.textContent).not.toMatch(/categor/i);
	});

	it("says there are no requests when no status has any", async () => {
		pageData.current = { ...pageData.current, categoryBreakdown: [] };
		render(<MaintenanceInsightsSection />, { wrapper: Wrapper });
		expect(
			await screen.findByText("No maintenance requests yet"),
		).toBeInTheDocument();
		expect(document.body.textContent).not.toMatch(/categor/i);
	});
});

describe("the maintenance insights' day", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
	});

	it("asks for the figures on the owner's local day (66.3.1, DATE-01)", async () => {
		// 23:30 in Chicago on December 1: already December 2 in UTC.
		vi.stubEnv("TZ", "America/Chicago");
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
		maintenanceDays.length = 0;
		render(<MaintenanceInsightsSection />, { wrapper: Wrapper });
		await screen.findByText("Requests by status");
		expect(maintenanceDays.length).toBeGreaterThan(0);
		expect(new Set(maintenanceDays)).toEqual(new Set(["2026-12-01"]));
	});
});
