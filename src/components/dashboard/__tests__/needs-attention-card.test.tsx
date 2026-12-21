/**
 * The Needs attention card (dashboard audit 2026-12-12): what to look at
 * next, from the dashboard's stats and the shared 60-day expiring count.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardStats } from "#types/stats";

const { mockUseQuery } = vi.hoisted(() => ({ mockUseQuery: vi.fn() }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: (options: { queryKey: readonly unknown[] }) =>
		mockUseQuery(options),
}));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-12",
}));

import { NeedsAttentionCard } from "../needs-attention-card";

type AttentionStats = Pick<DashboardStats, "units" | "maintenance">;

function stats(
	overrides: {
		vacant?: number;
		available?: number;
		total?: number;
		open?: number;
		high?: number;
		urgent?: number;
	} = {},
): AttentionStats {
	const { vacant = 0, total = 5, open = 0, high = 0, urgent = 0 } = overrides;
	const { available = vacant } = overrides;
	return {
		units: {
			total,
			occupied: total - vacant,
			vacant,
			maintenance: 0,
			available,
			averageRent: 0,
			occupancyRate: 0,
			totalPotentialRent: 0,
			totalActualRent: 0,
		},
		maintenance: {
			total: open,
			open,
			inProgress: 0,
			completed: 0,
			completedToday: 0,
			avgResolutionTime: 0,
			byPriority: { low: 0, normal: 0, high, urgent },
		},
	};
}

interface QueryState {
	data: unknown;
	isPending: boolean;
}

let expiringCount = 0;
let urgentCount = 0;
/** Overrides for the next render: a query still loading, or one that failed. */
let expiringState: QueryState | null = null;
let maintenanceState: QueryState | null = null;

const PENDING: QueryState = { data: undefined, isPending: true };
const FAILED: QueryState = { data: undefined, isPending: false };

function setExpiring(count: number) {
	expiringCount = count;
}

function setUrgent(count: number) {
	urgentCount = count;
}

describe("NeedsAttentionCard", () => {
	beforeEach(() => {
		mockUseQuery.mockReset();
		setExpiring(0);
		setUrgent(0);
		expiringState = null;
		maintenanceState = null;
		mockUseQuery.mockImplementation(
			(options?: { queryKey: readonly unknown[] }) =>
				options?.queryKey.includes("count")
					? (expiringState ?? { data: expiringCount, isPending: false })
					: (maintenanceState ?? {
							data: { urgent: urgentCount },
							isPending: false,
						}),
		);
	});

	it("says all clear, with no rows, when nothing is pending", () => {
		render(<NeedsAttentionCard stats={stats()} />);

		expect(screen.getByText("All clear")).toBeInTheDocument();
		expect(screen.queryByRole("link")).toBeNull();
	});

	it("lists each pending kind as a link to where it is acted on, zeros left out", () => {
		setExpiring(2);
		render(<NeedsAttentionCard stats={stats({ vacant: 1, open: 0 })} />);

		const links = screen.getAllByRole("link");
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"/applications#application-links",
			"/leases",
		]);
		expect(links[0]).toHaveTextContent("1 vacant unit");
		expect(links[0]).toHaveTextContent(
			"5 units in all · Share an application link",
		);
		expect(links[1]).toHaveTextContent("2 leases ending soon");
		expect(links[1]).toHaveTextContent("Within 60 days");
	});

	// UX-16: the hash is the id of the Applications page's link panel, and the
	// panel lists units marked Vacant only.
	it("points at the id the Applications page gives its link panel", () => {
		render(<NeedsAttentionCard stats={stats({ vacant: 1 })} />);
		const hash = screen
			.getByRole("link", { name: /1 vacant unit/ })
			.getAttribute("href")
			?.split("#")[1];
		const page = readFileSync(
			path.join(process.cwd(), "src/app/(owner)/applications/page.tsx"),
			"utf8",
		);
		expect(page).toContain(`id="${hash}"`);
	});

	it("keeps the units list when no unlet unit is marked Vacant", () => {
		render(<NeedsAttentionCard stats={stats({ vacant: 1, available: 0 })} />);
		const row = screen.getByRole("link", { name: /1 vacant unit/ });
		expect(row).toHaveAttribute("href", "/units");
		expect(row).not.toHaveTextContent("application link");
	});

	it("calls out open urgent requests, and says nothing extra when there are none", () => {
		setUrgent(2);
		const { rerender } = render(
			// byPriority counts closed requests too; the card must not read it.
			<NeedsAttentionCard stats={stats({ open: 3, high: 9, urgent: 9 })} />,
		);
		const row = screen.getByRole("link", { name: /3 open requests/ });
		expect(row).toHaveAttribute("href", "/maintenance");
		expect(within(row).getByText("2 urgent")).toBeVisible();

		setUrgent(0);
		rerender(<NeedsAttentionCard stats={stats({ open: 1 })} />);
		const single = screen.getByRole("link", { name: /1 open request/ });
		expect(single).not.toHaveTextContent(/urgent/i);
	});

	it("counts expiring leases from the shared 60-day count query", () => {
		render(<NeedsAttentionCard stats={stats()} />);

		const key = mockUseQuery.mock.calls[0]?.[0]?.queryKey;
		expect(key).toEqual(
			expect.arrayContaining(["expiring", "count", 60, "2026-12-12"]),
		);
	});

	it.each([
		["the expiring count", () => (expiringState = PENDING)],
		["the maintenance stats", () => (maintenanceState = PENDING)],
	])("shows placeholders, not all clear, while %s loads", (_label, pend) => {
		pend();
		render(<NeedsAttentionCard stats={stats()} />);

		expect(screen.getByTestId("needs-attention-loading")).toHaveAttribute(
			"aria-busy",
			"true",
		);
		expect(screen.queryByText("All clear")).toBeNull();
		expect(screen.queryByRole("link")).toBeNull();
	});

	it("never claims all clear when the expiring count failed", () => {
		expiringState = FAILED;
		render(<NeedsAttentionCard stats={stats()} />);

		expect(screen.queryByText("All clear")).toBeNull();
		expect(
			screen.getByTestId("needs-attention-expiring-error"),
		).toHaveTextContent("Couldn't load leases ending soon.");
		expect(
			screen.getByRole("link", { name: "See your leases" }),
		).toHaveAttribute("href", "/leases");
	});

	it("keeps the rows it knows beside a failed expiring count", () => {
		expiringState = FAILED;
		render(<NeedsAttentionCard stats={stats({ vacant: 2 })} />);

		expect(screen.getByRole("link", { name: /2 vacant units/ })).toBeVisible();
		expect(
			screen.getByTestId("needs-attention-expiring-error"),
		).toBeInTheDocument();
	});

	it("says the urgent count is unknown when the maintenance stats failed", () => {
		maintenanceState = FAILED;
		render(<NeedsAttentionCard stats={stats({ open: 2 })} />);

		const row = screen.getByRole("link", { name: /2 open requests/ });
		expect(row).toHaveTextContent("Urgent count unavailable");
		expect(screen.queryByText("All clear")).toBeNull();
	});
});
