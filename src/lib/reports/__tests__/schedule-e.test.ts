import { describe, expect, it } from "vitest";
import type { ScheduleESummary } from "#types/reports";
import { EXPENSE_CATEGORY_SLUGS } from "../../../../supabase/functions/_shared/expense-categories";
import { generatePdfBlob } from "../generate-pdf";
import {
	buildScheduleECsv,
	buildScheduleEReport,
	defaultTaxYear,
	scheduleENotes,
	scheduleERows,
	scheduleEUnavailableReason,
} from "../schedule-e";

const property = (n: number) => ({
	id: `p${n}`,
	name: `House ${n}`,
	address: `${n} Oak St, Denton, TX 76201`,
	rentReceived: 1000.1 * n,
	expenses: { repairs: 100.05, hoa: 20.2, other_interest: 5 },
});

const summary = (count: number, year = 2026): ScheduleESummary => ({
	year,
	properties: Array.from({ length: count }, (_, i) => property(i + 1)),
});

const rowOf = (s: ScheduleESummary, key: string) =>
	scheduleERows(s).find((row) => row.key === key);

describe("the form's lines", () => {
	it("places every expense category on exactly one line", () => {
		const keys = scheduleERows(summary(1)).map((row) => row.key);
		expect([...keys].sort()).toEqual(
			[
				...EXPENSE_CATEGORY_SLUGS,
				"rent",
				"depreciation",
				"total",
				"net",
			].sort(),
		);
	});

	// Copied from the printed forms, not from the code.
	it.each([
		[2025, "13"],
		[2026, "13b"],
	])("follows the %i form, other interest on line %s", (year, interest) => {
		const s = summary(1, year);
		expect(scheduleERows(s).map((row) => row.line)).toEqual(
			`3 5 6 7 8 9 10 11 12 ${interest} 14 15 16 17 18 19 19 20 21`.split(" "),
		);
		expect(rowOf(s, "other_interest")?.line).toBe(interest);
	});
});

describe("scheduleERows", () => {
	it("totals to the cent, across and down", () => {
		const s = summary(2);
		expect(rowOf(s, "rent")).toMatchObject({
			line: "3",
			amounts: [1000.1, 2000.2],
			total: 3000.3,
		});
		expect(rowOf(s, "total")).toMatchObject({
			line: "20",
			amounts: [125.25, 125.25],
			total: 250.5,
		});
		expect(rowOf(s, "net")).toMatchObject({
			line: "21",
			amounts: [874.85, 1874.95],
			total: 2749.8,
		});
	});

	it("never prints depreciation as zero", () => {
		expect(rowOf(summary(1), "depreciation")).toMatchObject({
			line: "18",
			amounts: [null],
			total: null,
		});
	});

	it("shows a property that spent more than it received as negative", () => {
		const s = summary(1);
		s.properties[0] = { ...property(1), rentReceived: 0 };
		expect(rowOf(s, "net")?.amounts).toEqual([-125.25]);
	});
});

describe("the files", () => {
	it("writes a CSV with a column for each property", () => {
		const lines = buildScheduleECsv(summary(2)).split("\r\n");
		expect(lines[0]).toBe("Line,Description,House 1,House 2,Total");
		expect(lines[1]).toBe(
			'1a,Physical address,"1 Oak St, Denton, TX 76201","2 Oak St, Denton, TX 76201",',
		);
		expect(lines).toContain("14,Repairs,100.05,100.05,200.10");
		expect(lines).toContain(
			"18,Depreciation expense or depletion,Not included,Not included,Not included",
		);
	});

	it("starts each part of the PDF on its own page", async () => {
		const report = buildScheduleEReport(summary(4), "2027-01-05");
		const pages = async (sections: typeof report.sections) =>
			(await generatePdfBlob({ ...report, sections }).text()).match(
				/\/Type \/Page\b/g,
			)?.length;
		const short = report.sections.map((section) => ({
			heading: section.heading,
			newPage: section.newPage ?? false,
		}));
		expect(await pages(short)).toBe(3);
		// Whole, no part runs onto a second page.
		expect(await pages(report.sections)).toBe(3);
	});

	it("puts three properties on each part of the PDF, as the form does", () => {
		const { sections } = buildScheduleEReport(summary(4), "2027-01-05");
		expect(sections.map((section) => section.heading)).toEqual([
			"All properties",
			"Properties 1 to 3",
			"Property 4",
		]);
		expect(sections[2]?.table?.headers).toEqual([
			"Line",
			"Description",
			"A: House 4",
		]);
		expect(sections[2]?.table?.rows[1]).toEqual([
			"3",
			"Rents received",
			"$4,000.40",
		]);
	});
});

it("explains line 13a only from 2026, when the form gained it", () => {
	expect(scheduleENotes(2025).join(" ")).not.toContain("13a");
	expect(scheduleENotes(2026).join(" ")).toContain("13a");
});

it("has a reason to turn the downloads off only for an empty year", () => {
	expect(scheduleEUnavailableReason(summary(0))).toContain("2026");
	expect(scheduleEUnavailableReason(summary(1))).toBeNull();
});

it("opens on last year while its return is due", () => {
	expect(defaultTaxYear("2027-01-01")).toBe(2026);
	expect(defaultTaxYear("2027-04-30")).toBe(2026);
	expect(defaultTaxYear("2027-05-01")).toBe(2027);
});
