/**
 * @vitest-environment jsdom
 * One definition of an active lease (fix list P1-4).
 *
 * The dashboard said 16 active leases while this page said Active 15 beside
 * Expiring Soon 1: the page's Active card counted the display status, which
 * reads "expiring" for an active lease inside the ending-soon window, so the
 * leases ending soon fell out of Active. Expiring Soon is a subset of Active:
 * the Active card counts every active lease, the Expiring Soon card says it
 * is included, and the Active filter lists the same leases the card counts.
 */
import type { VirtualItem } from "@tanstack/react-virtual";
import { act, cleanup, screen, within } from "@testing-library/react";
import { addDays } from "date-fns";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import { useLeasesStore } from "#stores/leases-store";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";

const { leaseList } = vi.hoisted(() => ({
	leaseList: {
		current: {
			data: undefined as unknown,
			isLoading: false,
			error: null as Error | null,
		},
	},
}));
vi.mock("#hooks/api/use-lease", () => ({
	useLeaseList: () => leaseList.current,
}));
// jsdom lays nothing out, so the real virtualizer renders no row; this one
// renders every row.
vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: ({ count }: { count: number }) => ({
		getTotalSize: () => count * 64,
		getVirtualItems: (): VirtualItem[] =>
			Array.from({ length: count }, (_, index) => ({
				index,
				start: index * 64,
				size: 64,
				end: index * 64 + 64,
				key: index,
				lane: 0,
			})),
		measureElement: () => undefined,
	}),
}));

import LeasesPage from "#app/(owner)/leases/page";

function lease(index: number, status: string, endDate: string) {
	return {
		...DEFAULT_LEASE,
		id: `lease-${index}`,
		lease_status: status,
		end_date: endDate,
		tenant: { id: `t-${index}`, name: `Tenant ${index}` },
		unit: {
			id: `u-${index}`,
			unit_number: String(index),
			property: { id: "p-1", name: "Maple Court", address_line1: "" },
		},
	};
}

/** The demo account's shape: 16 active leases, one ending soon, one draft. */
function seedSixteenActive() {
	const soon = formatLocalYmd(addDays(new Date(), 30));
	const data = [
		...Array.from({ length: 15 }, (_, i) => lease(i, "active", "2099-12-31")),
		lease(15, "active", soon),
		lease(16, "draft", "2099-12-31"),
	];
	leaseList.current = {
		data: { data, total: data.length },
		isLoading: false,
		error: null,
	};
}

/** The stat tile whose label reads `label`. */
function tile(label: string): HTMLElement {
	const found = [
		...document.querySelectorAll<HTMLElement>("[data-slot=stat]"),
	].filter(
		(node) =>
			node.querySelector("[data-slot=stat-label]")?.textContent === label,
	);
	expect(found).toHaveLength(1);
	return found[0] as HTMLElement;
}

function figure(label: string): string | null | undefined {
	return tile(label).querySelector("[data-slot=stat-value]")?.textContent;
}

function tenantRows(): number {
	return screen
		.getAllByRole("row")
		.filter((row) => /Tenant \d+/.test(row.textContent ?? "")).length;
}

describe("the leases page's active count (fix list P1-4)", () => {
	afterEach(() => {
		cleanup();
		useLeasesStore.getState().reset();
	});

	it("counts every active lease, the one ending soon included", () => {
		seedSixteenActive();
		render(<LeasesPage />);
		expect(figure("Total Leases")).toBe("17");
		// 16, as the dashboard reads; it read 15 beside Expiring Soon 1.
		expect(figure("Active")).toBe("16");
		expect(figure("Expiring Soon")).toBe("1");
	});

	it("says Expiring Soon is part of Active, on that card alone", () => {
		seedSixteenActive();
		render(<LeasesPage />);
		expect(
			within(tile("Expiring Soon")).getByText("Included in Active"),
		).toBeInTheDocument();
		expect(screen.getAllByText("Included in Active")).toHaveLength(1);
	});

	it("lists under the Active filter the leases the Active card counts", () => {
		seedSixteenActive();
		// One page holds every lease, so the rows are the filter's whole answer.
		useLeasesStore.setState({ itemsPerPage: 50 });
		render(<LeasesPage />);
		expect(tenantRows()).toBe(17);
		act(() => {
			useLeasesStore.getState().setStatusFilter("active");
		});
		expect(tenantRows()).toBe(16);
		act(() => {
			useLeasesStore.getState().setStatusFilter("expiring");
		});
		expect(tenantRows()).toBe(1);
		act(() => {
			useLeasesStore.getState().setStatusFilter("draft");
		});
		expect(tenantRows()).toBe(1);
	});
});
