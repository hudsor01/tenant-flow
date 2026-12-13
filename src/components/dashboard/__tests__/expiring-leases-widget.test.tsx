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

/** `count` undefined: the count query is still loading or failed. */
function setData(rows: number, count: number | undefined, listFailed = false) {
	mockUseQuery.mockImplementation(
		(options?: { queryKey: readonly unknown[] }) =>
			options?.queryKey.includes("count")
				? { data: count, isLoading: false }
				: listFailed
					? { data: undefined, isLoading: false, isError: true }
					: {
							data: Array.from({ length: rows }, (_, i) => lease(i)),
							isLoading: false,
							isError: false,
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

	it("states no total while the window's count is unknown, not the list's length", () => {
		setData(5, undefined);
		render(<ExpiringLeasesWidget />);

		expect(
			screen.getByText("Leases expiring in the next 60 days, soonest first."),
		).toBeInTheDocument();
		expect(screen.queryByText(/^5 leases/)).toBeNull();
		expect(screen.getAllByRole("listitem")).toHaveLength(5);
	});

	it("never states a count lower than the rows it lists", () => {
		setData(3, 1);
		render(<ExpiringLeasesWidget />);

		expect(
			screen.getByText("Leases expiring in the next 60 days, soonest first."),
		).toBeInTheDocument();
	});

	it("says the list failed to load rather than all caught up", () => {
		setData(0, 0, true);
		render(<ExpiringLeasesWidget />);

		expect(
			screen.getByText("Couldn't load leases ending soon."),
		).toBeInTheDocument();
		expect(screen.queryByText(/all caught up/)).toBeNull();
		expect(screen.queryByText(/^No leases expiring/)).toBeNull();
	});

	it("shows each row's lines in full on hover, since the card truncates them", () => {
		setData(1, 1);
		render(<ExpiringLeasesWidget />);

		expect(screen.getByText("Tenant 0 · Unit A")).toHaveAttribute(
			"title",
			"Tenant 0 · Unit A",
		);
		const where = screen.getByText(/^Oak Ridge · ends/);
		expect(where).toHaveAttribute("title", where.textContent);
	});
});
