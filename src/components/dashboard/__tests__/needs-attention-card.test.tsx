/**
 * The Needs attention card (dashboard audit 2026-12-12): what to look at
 * next, from the dashboard's stats and the shared 60-day expiring count.
 */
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
		total?: number;
		open?: number;
		high?: number;
		urgent?: number;
	} = {},
): AttentionStats {
	const { vacant = 0, total = 5, open = 0, high = 0, urgent = 0 } = overrides;
	return {
		units: {
			total,
			occupied: total - vacant,
			vacant,
			maintenance: 0,
			available: vacant,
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

let expiringCount = 0;
let urgentCount = 0;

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
		mockUseQuery.mockImplementation(
			(options?: { queryKey: readonly unknown[] }) =>
				options?.queryKey.includes("expiring-count")
					? { data: expiringCount }
					: { data: { urgent: urgentCount } },
		);
	});

	it("says all clear, with no rows, when nothing is pending", () => {
		render(<NeedsAttentionCard stats={stats()} />);

		expect(screen.getByText("All clear")).toBeInTheDocument();
		expect(screen.queryByRole("link")).toBeNull();
	});

	it("lists each pending kind as a link to its list, zeros left out", () => {
		setExpiring(2);
		render(<NeedsAttentionCard stats={stats({ vacant: 1, open: 0 })} />);

		const links = screen.getAllByRole("link");
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"/units",
			"/leases",
		]);
		expect(links[0]).toHaveTextContent("1 vacant unit");
		expect(links[0]).toHaveTextContent("5 units in all");
		expect(links[1]).toHaveTextContent("2 leases ending soon");
		expect(links[1]).toHaveTextContent("Within 60 days");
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
		expect(single).not.toHaveTextContent("priority");
	});

	it("counts expiring leases from the shared 60-day count query", () => {
		render(<NeedsAttentionCard stats={stats()} />);

		const key = mockUseQuery.mock.calls[0]?.[0]?.queryKey;
		expect(key).toEqual(
			expect.arrayContaining(["expiring-count", 60, "2026-12-12"]),
		);
	});
});
