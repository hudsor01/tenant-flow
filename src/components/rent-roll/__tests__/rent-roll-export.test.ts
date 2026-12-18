/**
 * The rent roll's CSV and PDF (66.5 UI-SPEC S3, D-08, UI-13, Pitfall 3): both
 * reflect exactly the month on screen, vacant, untracked and subtotal rows
 * included. An untracked figure is the text "Not tracked", never 0 or 0.00;
 * every subtotal and total is the one SQL sent (the fixture's differ from the
 * row sum on purpose); a tenant name a spreadsheet would run is neutralized.
 */
import { describe, expect, it } from "vitest";
import {
	buildRentRollCsv,
	buildRentRollReport,
	rentRollFilename,
} from "../rent-roll-export";
import { flattenRentRoll, RENT_ROLL_ITEM_HEIGHT } from "../rent-roll-items";
import {
	MAPLE_COURT,
	OAK_ROW,
	rentRollFixture,
	trackedRow,
	untrackedOnlyRoll,
} from "./rent-roll-fixture";

const HEADER =
	"Property,Unit,Tenant,Lease rent,Charged,Received,Month balance,Earlier balance,Total owed,Days late,Status";

function csvLines(csv: string): string[] {
	return csv.split("\r\n");
}

describe("flattenRentRoll (UI-04)", () => {
	it("lists header, rows and subtotal per property, in the RPC's order", () => {
		const items = flattenRentRoll(rentRollFixture());
		expect(items.map((item) => item.kind)).toEqual([
			"property",
			"lease",
			"vacant",
			"lease",
			"subtotal",
			"property",
			"lease",
		]);
		expect(items[1]).toMatchObject({
			kind: "lease",
			property: MAPLE_COURT,
			row: MAPLE_COURT.rows[0],
		});
		expect(items[2]).toMatchObject({ row: MAPLE_COURT.rows[1] });
		expect(items[3]).toMatchObject({ row: MAPLE_COURT.rows[2] });
	});

	it("gives an all-untracked property no subtotal item", () => {
		const items = flattenRentRoll(untrackedOnlyRoll());
		expect(items).toEqual([
			{ kind: "property", property: OAK_ROW },
			{ kind: "lease", property: OAK_ROW, row: OAK_ROW.rows[0] },
		]);
	});

	it("sizes the items 44 / 64 / 64 / 56", () => {
		expect(RENT_ROLL_ITEM_HEIGHT).toEqual({
			property: 44,
			lease: 64,
			vacant: 64,
			subtotal: 56,
		});
	});
});

describe("buildRentRollCsv (S3)", () => {
	it("writes the exact header", () => {
		expect(csvLines(buildRentRollCsv(rentRollFixture()))[0]).toBe(HEADER);
	});

	it("writes every row kind, subtotals and the totals from SQL", () => {
		expect(csvLines(buildRentRollCsv(rentRollFixture())).slice(1)).toEqual([
			"Maple Court,Unit 1,Ana Diaz,1500.00,1500.00,0.00,1500.00,200.00,1700.00,3,Late",
			"Maple Court,Unit 2,,,,,,,,,Vacant",
			`Maple Court,Unit 3,"'=HYPERLINK(""x"")",1200.00,Not tracked,Not tracked,Not tracked,Not tracked,Not tracked,,Not tracked`,
			// 9999.99 is the fixture's SQL subtotal, not the rows' 1700.
			"Maple Court,,,,1500.00,0.00,1500.00,200.00,9999.99,,Total",
			"Oak Row,Main House,Ben Ode,950.00,Not tracked,Not tracked,Not tracked,Not tracked,Not tracked,,Not tracked",
			"All properties,,,,1500.00,0.00,1500.00,200.00,8888.88,,Total",
		]);
	});

	it("neutralizes a tenant name a spreadsheet would run as a formula", () => {
		const csv = buildRentRollCsv(rentRollFixture());
		expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
		expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
	});

	it("never writes 0 or 0.00 for an untracked figure (Pitfall 3)", () => {
		const untracked = csvLines(buildRentRollCsv(untrackedOnlyRoll()))[1] ?? "";
		const cells = untracked.split(",");
		// Charged, Received, Month balance, Earlier balance, Total owed.
		expect(cells.slice(4, 9)).toEqual(Array(5).fill("Not tracked"));
		expect(cells).not.toContain("0");
		expect(cells).not.toContain("0.00");
	});

	it("writes Paid and Not late, with an empty Days late", () => {
		const roll = rentRollFixture({
			properties: [
				{
					...MAPLE_COURT,
					rows: [
						trackedRow({ daysLate: null, received: 1700, totalOwed: 0 }),
						trackedRow({ daysLate: null }),
					],
				},
			],
		});
		const lines = csvLines(buildRentRollCsv(roll));
		expect(lines[1]).toBe(
			"Maple Court,Unit 1,Ana Diaz,1500.00,1500.00,1700.00,1500.00,200.00,0.00,,Paid",
		);
		expect(lines[2]).toBe(
			"Maple Court,Unit 1,Ana Diaz,1500.00,1500.00,0.00,1500.00,200.00,1700.00,,Not late",
		);
	});

	it("leaves out the All properties row when no lease is tracked", () => {
		const lines = csvLines(buildRentRollCsv(untrackedOnlyRoll()));
		expect(lines).toHaveLength(2);
		expect(lines.some((line) => line.startsWith("All properties"))).toBe(false);
	});
});

describe("rentRollFilename", () => {
	it("names the month and the format", () => {
		expect(rentRollFilename("2026-12", "csv")).toBe("rent-roll-2026-12.csv");
		expect(rentRollFilename("2026-12", "pdf")).toBe("rent-roll-2026-12.pdf");
	});
});

describe("buildRentRollReport (S3, UI-13)", () => {
	const report = buildRentRollReport(rentRollFixture(), "2026-12-14");

	it("titles the month and the day balances stand at", () => {
		expect(report.title).toBe("Rent Roll");
		expect(report.subtitle).toBe("December 2026 · Balances as of Dec 14, 2026");
		expect(report.periodStart).toBe("2026-12-01");
		expect(report.periodEnd).toBe("2026-12-31");
	});

	it("has one section per property, then All properties", () => {
		expect(report.sections.map((section) => section.heading)).toEqual([
			"Maple Court",
			"Oak Row",
			"All properties",
		]);
	});

	it("writes each row, Not tracked figures and the SQL subtotal", () => {
		const maple = report.sections[0];
		expect(maple?.table?.headers).toEqual([
			"Unit",
			"Tenant",
			"Lease rent",
			"Charged",
			"Received",
			"Earlier balance",
			"Total owed",
			"Days late",
		]);
		expect(maple?.table?.rows).toEqual([
			[
				"Unit 1",
				"Ana Diaz",
				"$1,500.00",
				"$1,500.00",
				"$0.00",
				"$200.00",
				"$1,700.00",
				"3 days late",
			],
			["Unit 2", "Vacant", "", "", "", "", "", ""],
			[
				"Unit 3",
				'=HYPERLINK("x")',
				"$1,200.00",
				"Not tracked",
				"Not tracked",
				"Not tracked",
				"Not tracked",
				"Not tracked",
			],
			["Total", "", "", "$1,500.00", "$0.00", "$200.00", "$9,999.99", ""],
		]);
		expect(maple?.note).toBe("1 lease not tracked, left out of the total.");
	});

	it("gives an all-untracked property no Total row", () => {
		const oak = report.sections[1];
		expect(oak?.table?.rows).toEqual([
			[
				"Main House",
				"Ben Ode",
				"$950.00",
				"Not tracked",
				"Not tracked",
				"Not tracked",
				"Not tracked",
				"Not tracked",
			],
		]);
	});

	it("omits the note key when a property has no untracked lease", () => {
		const tracked = buildRentRollReport(
			rentRollFixture({
				properties: [
					{
						...MAPLE_COURT,
						subtotal: { ...MAPLE_COURT.subtotal, untrackedLeases: 0 },
						rows: [trackedRow()],
					},
				],
			}),
			"2026-12-14",
		);
		expect("note" in (tracked.sections[0] ?? {})).toBe(false);
	});

	it("closes with the SQL totals and the basis paragraph", () => {
		const all = report.sections[2];
		expect(all?.rows).toEqual([
			{ label: "Charged", value: "$1,500.00" },
			{ label: "Received", value: "$0.00" },
			{ label: "Earlier balance", value: "$200.00" },
			{ label: "Total owed", value: "$8,888.88" },
			{ label: "Late leases", value: 1 },
			{ label: "Leases not tracked", value: 2 },
		]);
		expect(all?.paragraphs).toEqual([
			"Charged and Received cover charges due in December 2026 and the payments recorded against them. Lease rent is each lease's monthly rent, shown for reference and never added to a total.",
		]);
	});

	it("prints no money total when no lease is tracked (UI-11)", () => {
		const all = buildRentRollReport(untrackedOnlyRoll(), "2026-12-14")
			.sections[1];
		expect(all?.heading).toBe("All properties");
		expect(all?.rows).toEqual([
			{ label: "Late leases", value: 0 },
			{ label: "Leases not tracked", value: 1 },
		]);
	});
});
