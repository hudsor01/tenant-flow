/**
 * The expiring-leases card states the whole window's count (dashboard audit
 * 2026-12-12): its list stops at five, and it read "5 leases expiring" for
 * eight.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUseQuery, renew } = vi.hoisted(() => ({
	mockUseQuery: vi.fn(),
	renew: vi.fn(),
}));

vi.mock("#hooks/api/use-lease-lifecycle-mutations", () => ({
	useRenewLeaseMutation: () => ({ mutateAsync: renew, isPending: false }),
}));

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
	rent_amount: 1000 + i,
	lease_status: "active",
	// Lease 1 was signed by its tenant, so its rent is locked.
	tenant_signed_at: i === 1 ? "2026-01-01T00:00:00Z" : null,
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

// Fix list 2026-12 UX-17: the card named the leases to renew and offered no
// way to renew one.
describe("Renew on the card", () => {
	beforeEach(() => {
		mockUseQuery.mockReset();
		renew.mockReset().mockResolvedValue({});
	});

	it("renews the row's lease, then puts focus on the card when the row leaves", async () => {
		const user = userEvent.setup();
		setData(3, 3);
		const { rerender } = render(<ExpiringLeasesWidget />);
		// The refetch the renewal starts: the renewed lease is off the list.
		renew.mockImplementation(async () => {
			setData(2, 2);
			rerender(<ExpiringLeasesWidget />);
		});

		await user.click(
			screen.getByRole("button", {
				name: "Renew lease for Tenant 2, Unit 102",
			}),
		);
		const dialog = await screen.findByRole("dialog", { name: "Renew Lease" });
		await user.click(
			within(dialog).getByRole("button", { name: "Renew Lease" }),
		);

		expect(renew).toHaveBeenCalledExactlyOnceWith({
			id: "lease-2",
			data: { end_date: "2027-12-22" },
		});
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("region", { name: "Leases expiring soon" }),
			),
		);
	});

	it("returns focus to the row's button on Cancel", async () => {
		const user = userEvent.setup();
		setData(1, 1);
		render(<ExpiringLeasesWidget />);
		const button = screen.getByRole("button", { name: /^Renew lease for/ });
		await user.click(button);
		await user.click(await screen.findByRole("button", { name: "Cancel" }));

		await waitFor(() => expect(document.activeElement).toBe(button));
		expect(renew).not.toHaveBeenCalled();
	});

	it("locks the rent on a lease its tenant signed, and not on another", async () => {
		const user = userEvent.setup();
		setData(2, 2);
		render(<ExpiringLeasesWidget />);
		for (const [name, locked] of [
			[/Tenant 1,/, true],
			[/Tenant 0,/, false],
		] as const) {
			await user.click(screen.getByRole("button", { name }));
			const adjust = await screen.findByRole("button", {
				name: /adjust rent/i,
			});
			expect(adjust.hasAttribute("disabled")).toBe(locked);
			await user.keyboard("{Escape}");
			await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		}
	});

	it("keeps each row's button beside its link, not in it, and lets it wrap", () => {
		setData(2, 2);
		render(<ExpiringLeasesWidget />);
		for (const row of screen.getAllByRole("listitem")) {
			const button = within(row).getByRole("button");
			expect(button.closest("a")).toBeNull();
			expect(row).toHaveClass("flex-wrap");
		}
	});
});
