/**
 * The sample rent roll: its figures add up as a real roll's do, it says it is
 * made up, and no row leads to a lease that does not exist.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: ({ count }: { count: number }) => ({
		getTotalSize: () => count * 64,
		getVirtualItems: () =>
			Array.from({ length: count }, (_, index) => ({
				index,
				start: index * 64,
				size: 64,
				end: (index + 1) * 64,
				key: index,
				lane: 0,
			})),
		measureElement: () => undefined,
	}),
}));

import { sampleRentRoll } from "../sample-rent-roll";
import { SampleRentRoll } from "../sample-rent-roll-view";

describe("sampleRentRoll", () => {
	it("is last month's roll, across a year end", () => {
		expect(sampleRentRoll("2026-12-22")).toMatchObject({
			month: "2026-11-01",
			today: "2026-11-20",
		});
		expect(sampleRentRoll("2027-01-02").month).toBe("2026-12-01");
	});

	it("adds up", () => {
		const { totals, properties } = sampleRentRoll("2026-12-22");
		expect(totals).toEqual({
			trackedLeases: 6,
			untrackedLeases: 0,
			lateLeases: 3,
			vacantUnits: 1,
			units: 7,
			properties: 3,
			charged: 9050,
			received: 7000,
			monthBalance: 2050,
			earlierBalance: 150,
			totalOwed: 2200,
		});
		expect(
			properties.reduce((sum, p) => sum + (p.subtotal.totalOwed ?? 0), 0),
		).toBe(totals.totalOwed);
	});

	it("counts days late from the oldest unpaid rent", () => {
		const late = sampleRentRoll("2026-12-22")
			.properties.flatMap((property) => property.rows)
			.filter((row) => row.daysLate !== null)
			.map((row) => [row.tenantName, row.daysLate]);
		// November 1 to 20, and October 1 (31 days) to November 20.
		expect(late).toEqual([
			["Marcus Lee", 19],
			["Priya Shah", 19],
			["Tom Walsh", 50],
		]);
	});
});

describe("SampleRentRoll", () => {
	it("says it is made up and links only to setup", () => {
		render(<SampleRentRoll />);
		expect(
			screen.getByText("These properties and tenants are made up"),
		).toBeVisible();
		expect(screen.getByText("Marcus Lee")).toBeInTheDocument();
		expect(
			screen.getAllByRole("link").map((link) => link.getAttribute("href")),
		).toEqual(["/dashboard"]);
		expect(screen.queryByRole("checkbox")).toBeNull();
	});
});
