/**
 * Pins tour step 5 to the sidebar state (D-39, ledger S7, VD-36). The rail is
 * the target only when it is docked and expanded; a sheet or a collapsed rail
 * sends the step to the header trigger, and the copy follows the target rather
 * than the tour's own below-768px width flag. Steps 1-4 and the step count are
 * pinned too, so stored tour progress stays valid.
 */
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SidebarTourTargetInput } from "#components/tours/sidebar-tour-target";

const sidebarMock = vi.hoisted(() => ({
	value: { isMobile: false, state: "expanded" } as SidebarTourTargetInput,
}));

vi.mock("#components/ui/sidebar", () => ({
	useSidebar: () => sidebarMock.value,
}));

// The populated dashboard the last test renders beside the tour: its
// recharts leaves resolve to their skeletons (`next/dynamic` with
// `ssr: false` never resolves in jsdom), the collection rate tile (no tour
// target, its own query) is a stub, and the Needs attention card's two
// counts answer at once.
vi.mock("next/dynamic", () => ({
	__esModule: true,
	default: (_loader: unknown, options?: { loading?: () => ReactNode }) => {
		const Loading = options?.loading;
		return () => (Loading ? <Loading /> : null);
	},
}));

vi.mock("#components/ledger/collection-rate-kpi", () => ({
	CollectionRateKpi: () => <div data-testid="collection-rate-kpi-stub" />,
}));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: (options: { queryKey: readonly unknown[] }) =>
		options.queryKey.includes("count")
			? { data: 0, isPending: false }
			: { data: { urgent: 0 }, isPending: false },
}));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-12",
}));

vi.mock("#hooks/api/use-tour-progress", () => ({
	getTourProgress: vi.fn().mockResolvedValue({ status: "completed" }),
	updateTourProgress: vi.fn().mockResolvedValue(undefined),
}));

interface StubProps {
	children?: ReactNode;
	target?: string;
	side?: string;
	className?: string;
	stepFooter?: ReactNode;
}

vi.mock("#components/ui/tour", () => {
	const Passthrough = ({ children }: StubProps) => <>{children}</>;
	const Nothing = (_props: StubProps) => null;
	return {
		Tour: ({ children, stepFooter }: StubProps) => (
			<>
				{children}
				{stepFooter}
			</>
		),
		TourPortal: Passthrough,
		TourHeader: Passthrough,
		TourFooter: ({ children, className }: StubProps) => (
			<div data-testid="tour-footer" className={className}>
				{children}
			</div>
		),
		TourStep: ({ children, target, side }: StubProps) => (
			<div data-testid="tour-step" data-target={target} data-side={side}>
				{children}
			</div>
		),
		TourTitle: ({ children }: StubProps) => <h2>{children}</h2>,
		TourDescription: ({ children, className }: StubProps) => (
			<p data-testid="tour-description" className={className}>
				{children}
			</p>
		),
		TourClose: Nothing,
		TourArrow: Nothing,
		TourSpotlight: Nothing,
		TourSkip: Nothing,
		TourPrev: Nothing,
		TourNext: Nothing,
		TourStepCounter: Nothing,
	};
});

import type { KpiBentoRowProps } from "#components/dashboard/components/kpi-helpers";
import { Dashboard } from "#components/dashboard/dashboard";
import type { DashboardStats } from "#types/stats";
import { OwnerOnboardingTour } from "../owner-onboarding-tour";

const TRIGGER_COPY =
	"Access Properties, Tenants, Leases, and more from the menu.";
const RAIL_COPY =
	"Use the sidebar to access Properties, Tenants, Leases, Maintenance, Documents, Analytics, and Reports. You're all set to manage your properties!";

async function renderSteps(input: SidebarTourTargetInput) {
	sidebarMock.value = input;
	render(<OwnerOnboardingTour />);
	return screen.findAllByTestId("tour-step");
}

describe("OwnerOnboardingTour step 5 (D-39)", () => {
	beforeEach(() => {
		sidebarMock.value = { isMobile: false, state: "expanded" };
	});

	it("targets the rail on the right with the desktop copy when docked and expanded", async () => {
		const steps = await renderSteps({ isMobile: false, state: "expanded" });
		const step = steps[4]!;
		expect(step).toHaveAttribute("data-target", "[data-tour='sidebar-nav']");
		expect(step).toHaveAttribute("data-side", "right");
		const description = within(step).getByTestId("tour-description");
		expect(description).toHaveTextContent(RAIL_COPY);
		expect(step).not.toHaveTextContent(TRIGGER_COPY);
	});

	it("targets the trigger below with the menu copy when the docked rail is collapsed", async () => {
		const steps = await renderSteps({ isMobile: false, state: "collapsed" });
		const step = steps[4]!;
		expect(step).toHaveAttribute(
			"data-target",
			"[data-tour='sidebar-trigger']",
		);
		expect(step).toHaveAttribute("data-side", "bottom");
		expect(within(step).getByTestId("tour-description")).toHaveTextContent(
			TRIGGER_COPY,
		);
	});

	it("keys the copy on the target, not the width flag, when the sidebar is a sheet", async () => {
		expect(window.innerWidth).toBeGreaterThanOrEqual(768);
		const steps = await renderSteps({ isMobile: true, state: "expanded" });
		const step = steps[4]!;
		expect(step).toHaveAttribute(
			"data-target",
			"[data-tour='sidebar-trigger']",
		);
		expect(step).toHaveAttribute("data-side", "bottom");
		const description = within(step).getByTestId("tour-description");
		expect(description).toHaveTextContent(TRIGGER_COPY);
		expect(description.className).toBe("");
	});

	it("lays the footer out with the step counter left and the buttons right", async () => {
		await renderSteps({ isMobile: false, state: "expanded" });
		// The primitive's own sm:justify-end must give way (tailwind-merge keeps
		// the caller's): under it the counter sat against the buttons
		// (2026-12-13).
		expect(screen.getByTestId("tour-footer").className.split(" ")).toEqual(
			expect.arrayContaining(["w-full", "items-center", "sm:justify-between"]),
		);
	});

	it("keeps steps 1-4, the step count and the step-5 title", async () => {
		const steps = await renderSteps({ isMobile: false, state: "expanded" });
		expect(steps).toHaveLength(5);
		expect(
			steps.slice(0, 4).map((step) => step.getAttribute("data-target")),
		).toEqual([
			"[data-testid='dashboard-stats']",
			"[data-tour='trends-section']",
			"[data-tour='needs-attention']",
			"[data-tour='portfolio-section']",
		]);
		expect(
			within(steps[4]!).getByRole("heading", { level: 2 }),
		).toHaveTextContent("Navigate Your Portal");
	});

	// Step 2 spotlights the trends section: the scheduled rent chart (30
	// days or 6 months) and today's occupancy (the Needs attention card in
	// that row is step 3's). Its copy said to compare each metric against 30
	// days ago and named maintenance, neither of which the charts show; the
	// "30 days ago" chips are on step 1's tiles (cycle 2, F73). Step 1
	// spotlights the KPI row (scheduled rent, occupancy, open maintenance and
	// the collection rate since the 2026-12-12 audit): no tenant figure,
	// though its copy named "tenant status" (66.2-39 fix round 4, G40).
	it("describes only what steps 1 and 2 spotlight", async () => {
		const steps = await renderSteps({ isMobile: false, state: "expanded" });
		const [stats, trends] = steps.map(
			(step) => within(step).getByTestId("tour-description").textContent,
		);
		expect(stats).toMatch(
			/scheduled rent, occupancy, open maintenance and your collection rate at a glance/,
		);
		expect(stats).toMatch(/compare against 30 days ago/);
		expect(stats).not.toMatch(/tenant/i);
		expect(trends).toMatch(/scheduled rent over the last 30 days or 6 months/);
		expect(trends).toMatch(/occupied today/);
		expect(trends).not.toMatch(/maintenance|compare/i);
	});

	it("names step 1's figures on a phone too, and no tenant figure", async () => {
		// The tour picks its phone copy below 768px of window width.
		const width = vi.spyOn(window, "innerWidth", "get").mockReturnValue(390);
		const [stats] = (
			await renderSteps({ isMobile: true, state: "expanded" })
		).map((step) => within(step).getByTestId("tour-description").textContent);
		width.mockRestore();
		expect(stats).toBe(
			"View your portfolio overview: scheduled rent, occupancy, open maintenance and collection rate.",
		);
		expect(stats).not.toMatch(/tenant/i);
	});

	it("points every dashboard step at a block the populated dashboard renders", async () => {
		const steps = await renderSteps({ isMobile: false, state: "expanded" });
		const targets = steps
			.slice(0, 4)
			.map((step) => step.getAttribute("data-target") ?? "");
		render(
			<Dashboard
				kpiData={POPULATED_KPI}
				monthlyRevenue={[]}
				monthlyRevenue6mo={[]}
				units={{ occupied: 3, vacant: 1, total: 4 }}
				propertyPerformance={[
					{
						id: "p1",
						name: "Maple Court",
						address: "1 Maple Ave",
						totalUnits: 4,
						occupiedUnits: 3,
						monthlyRevenue: 4500,
						openMaintenance: 1,
					},
				]}
			/>,
		);

		// Steps 1 to 4 spotlight the dashboard; step 5 the shell's sidebar,
		// pinned by the tests above and app-shell.test.tsx's tour anchors.
		expect(targets).toHaveLength(4);
		for (const target of targets) {
			const block = document.querySelector(target);
			expect(block, target).not.toBeNull();
			expect(block?.closest('[data-testid="tour-step"]'), target).toBeNull();
		}
		// The tour opens once the trends row renders, one of these targets, so
		// it never starts on the empty dashboard or the skeleton, which have
		// none.
		expect(targets).toContain("[data-tour='trends-section']");
	});

	// Step 3's wider copy runs from 768px, below the dock's 1024px, and the
	// search shortcut takes Ctrl as well as ⌘ (app-shell.tsx).
	it("names a shortcut that works at every width and on every platform in step 3", async () => {
		const steps = await renderSteps({ isMobile: false, state: "expanded" });
		const attention = within(steps[2]!).getByTestId(
			"tour-description",
		).textContent;
		expect(attention).not.toMatch(/dock/i);
		expect(attention).toMatch(/Ctrl\+K \(⌘K on a Mac\)/);
	});
});

const POPULATED_STATS: DashboardStats = {
	properties: {
		total: 1,
		occupied: 1,
		vacant: 0,
		occupancyRate: 75,
		totalMonthlyRent: 4500,
		averageRent: 1500,
	},
	tenants: { total: 3, active: 3, inactive: 0, newThisMonth: 0 },
	units: {
		total: 4,
		occupied: 3,
		vacant: 1,
		maintenance: 0,
		available: 1,
		averageRent: 1500,
		occupancyRate: 75,
		totalPotentialRent: 6000,
		totalActualRent: 4500,
	},
	leases: { total: 3, active: 3, expired: 0, expiringSoon: 0 },
	maintenance: {
		total: 1,
		open: 1,
		inProgress: 0,
		completed: 0,
		completedToday: 0,
		avgResolutionTime: 0,
		byPriority: { low: 0, normal: 1, high: 0, urgent: 0 },
	},
	revenue: { monthly: 4500, yearly: 54000 },
};

const POPULATED_KPI: KpiBentoRowProps = {
	isLoading: false,
	stats: POPULATED_STATS,
	metricTrends: {
		occupancyRate: null,
		activeTenants: null,
		monthlyRevenue: null,
		openMaintenance: null,
	},
	timeSeries: { occupancyRate: [], monthlyRevenue: [] },
};
