/** One receipt split across properties (phase 77): the parts and their total. */
import { describe, expect, it } from "vitest";
import {
	expenseSplitSchema,
	MAX_SPLIT_PARTS,
	splitEvenly,
	splitRemainder,
} from "../expense-split";

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000a2";
const UNIT = "00000000-0000-4000-8000-0000000000b1";

const part = (
	property_id: string,
	amount: string,
	unit_id: string | null = null,
) => ({ property_id, unit_id, amount });

function messages(amount: string, parts: ReturnType<typeof part>[]) {
	const result = expenseSplitSchema.safeParse({
		amount,
		expense_date: "2026-12-04",
		category: "supplies",
		vendor_name: "",
		description: "",
		parts,
	});
	return (result.error?.issues ?? []).map((issue) => [
		issue.path.join("."),
		issue.message,
	]);
}

describe("splitEvenly", () => {
	it("gives the odd cents to the first parts, so they add up", () => {
		expect(splitEvenly("100", 3)).toEqual(["33.34", "33.33", "33.33"]);
		expect(splitEvenly("0.05", 3)).toEqual(["0.02", "0.02", "0.01"]);
		for (const total of ["19.99", "1234.57", "99999.01"]) {
			for (const count of [2, 3, 7]) {
				const parts = (splitEvenly(total, count) ?? []).map((amount) => ({
					amount,
				}));
				expect(parts).toHaveLength(count);
				expect(splitRemainder(total, parts)).toBe(0);
			}
		}
	});

	it("splits nothing without a total, or with fewer cents than parts", () => {
		expect(splitEvenly("", 2)).toBeNull();
		expect(splitEvenly("0.01", 2)).toBeNull();
	});
});

describe("splitRemainder", () => {
	it("counts in cents, where the dollars would drift", () => {
		// 0.1 + 0.2 is not 0.3 in floating point.
		expect(splitRemainder("0.30", [{ amount: "0.1" }, { amount: "0.2" }])).toBe(
			0,
		);
	});

	it("says what is left, or how far over, and counts an empty part as $0", () => {
		expect(splitRemainder("300", [{ amount: "180" }, { amount: "" }])).toBe(
			120,
		);
		expect(splitRemainder("300", [{ amount: "180" }, { amount: "130" }])).toBe(
			-10,
		);
		expect(splitRemainder("", [{ amount: "180" }])).toBeNull();
	});
});

describe("expenseSplitSchema", () => {
	it("takes parts that add up to the total", () => {
		expect(messages("300", [part(A, "180.25"), part(B, "119.75")])).toEqual([]);
	});

	it("refuses parts one cent under or over the total", () => {
		expect(messages("300", [part(A, "180"), part(B, "119.99")])).toEqual([
			["parts", "The parts must add up to the total. $0.01 is left to split."],
		]);
		expect(messages("300", [part(A, "180"), part(B, "120.01")])).toEqual([
			["parts", "The parts must add up to the total. They are $0.01 over it."],
		]);
	});

	it("asks for each part's property and amount", () => {
		expect(messages("300", [part(A, "300"), part("", "")])).toEqual([
			["parts.1.property_id", "Choose a property"],
			["parts.1.amount", "Enter the amount"],
		]);
	});

	it("takes two units of one property, and refuses the same place twice", () => {
		expect(messages("2", [part(A, "1"), part(A, "1", UNIT)])).toEqual([]);
		expect(messages("2", [part(A, "1", UNIT), part(A, "1", UNIT)])).toEqual([
			["parts.1.property_id", "This property and unit already have a part"],
		]);
	});

	it("needs two parts, and no more than the form offers", () => {
		expect(messages("1", [part(A, "1")])[0]?.[0]).toBe("parts");
		const many = Array.from({ length: MAX_SPLIT_PARTS + 1 }, () =>
			part(A, "1"),
		);
		expect(messages(String(many.length), many)).toContainEqual([
			"parts",
			`Split the receipt into ${MAX_SPLIT_PARTS} parts or fewer`,
		]);
	});
});
