/**
 * The expiring-leases card states the whole window's count (dashboard audit
 * 2026-12-12): its list stops at five, and it read "5 leases expiring" for
 * eight.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseQuery } = vi.hoisted(() => ({ mockUseQuery: vi.fn() }));

vi.mock("@tanstack/react-query", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-query")>()),
	useQuery: (options: { queryKey: readonly unknown[] }) =>
		mockUseQuery(options),
}));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-12",
}));

import { ExpiringLeasesWidget } from "../expiring-leases-widget";

const lease = (i: number) => ({
	id: `lease-${i}`,
	end_date: `2026-12-${String(20 + i).padStart(2, "0")}`,
	rent_amount: 1000,
	tenant_name: `Tenant ${i}`,
	unit_name: i === 0 ? "A" : `${100 + i}`,
	property_name: "Oak Ridge",
});

function setData(rows: number, count: number) {
	mockUseQuery.mockImplementation(
		(options?: { queryKey: readonly unknown[] }) =>
			options?.queryKey.includes("expiring-count")
				? { data: count, isLoading: false }
				: {
						data: Array.from({ length: rows }, (_, i) => lease(i)),
						isLoading: false,
					},
	);
}

describe("ExpiringLeasesWidget", () => {
	beforeEach(() => mockUseQuery.mockReset());

	it("states the window's count when it is more than the five listed", () => {
		setData(5, 8);
		render(<ExpiringLeasesWidget />);

		expect(
			screen.getByText(
				"8 leases expiring in the next 60 days; the soonest 5 below.",
			),
		).toBeInTheDocument();
		expect(screen.getAllByRole("listitem")).toHaveLength(5);
	});

	it("states the count plainly when every lease is listed", () => {
		setData(1, 1);
		render(<ExpiringLeasesWidget />);

		expect(
			screen.getByText("1 lease expiring in the next 60 days."),
		).toBeInTheDocument();
	});

	it("says none in the window when there are none", () => {
		setData(0, 0);
		render(<ExpiringLeasesWidget />);

		expect(
			screen.getByText("No leases expiring in the next 60 days."),
		).toBeInTheDocument();
	});

	it("names a unit as the rest of the app does", () => {
		setData(1, 1);
		render(<ExpiringLeasesWidget />);

		expect(screen.getByText("Tenant 0 · Unit A")).toBeInTheDocument();
	});
});
