import { describe, expect, it } from "vitest";
import {
	asRow,
	nullableNumber,
	nullableNumeric,
	nullableString,
	requireBoolean,
	requireNumber,
	requireNumeric,
	requireString,
	stringOrNull,
	toOneEmbed,
} from "#lib/row-shape";

describe("row-shape guards", () => {
	it("copies a row object and refuses anything else, naming the mapper", () => {
		const raw = { id: "1" };
		const row = asRow("mapThing", raw);
		expect(row).toEqual(raw);
		expect(row).not.toBe(raw);
		for (const bad of [null, [], "row", 1]) {
			expect(() => asRow("mapThing", bad)).toThrow(
				"mapThing: expected a row object",
			);
		}
	});

	it("requires a string for a NOT NULL column", () => {
		expect(requireString("mapThing", { name: "A" }, "name")).toBe("A");
		expect(requireString("mapThing", { name: "" }, "name")).toBe("");
		for (const bad of [undefined, null, 3]) {
			expect(() => requireString("mapThing", { name: bad }, "name")).toThrow(
				"mapThing: NOT NULL field 'name' missing or non-string",
			);
		}
	});

	it("reads a nullable column as null when absent and refuses a non-string", () => {
		expect(nullableString("mapThing", {}, "note")).toBeNull();
		expect(nullableString("mapThing", { note: null }, "note")).toBeNull();
		expect(nullableString("mapThing", { note: "x" }, "note")).toBe("x");
		expect(() => nullableString("mapThing", { note: 3 }, "note")).toThrow(
			"mapThing: 'note' is not a string",
		);
	});

	it("reads a lenient text column as the string, else null, never throwing", () => {
		expect(stringOrNull({ note: "x" }, "note")).toBe("x");
		expect(stringOrNull({ note: "" }, "note")).toBe("");
		expect(stringOrNull({}, "note")).toBeNull();
		for (const other of [null, 3, true, {}, []]) {
			expect(stringOrNull({ note: other }, "note")).toBeNull();
		}
	});

	it("requires a finite number for a NOT NULL number column", () => {
		expect(requireNumber("mapThing", { count: 3 }, "count")).toBe(3);
		expect(requireNumber("mapThing", { count: 0 }, "count")).toBe(0);
		expect(requireNumber("mapThing", { count: -1.5 }, "count")).toBe(-1.5);
		for (const bad of [undefined, null, "3", Number.NaN, Infinity, true]) {
			expect(() => requireNumber("mapThing", { count: bad }, "count")).toThrow(
				"mapThing: NOT NULL field 'count' missing or not a finite number",
			);
		}
	});

	it("reads a nullable number column as null when absent and refuses a non-finite number", () => {
		expect(nullableNumber("mapThing", {}, "rate")).toBeNull();
		expect(nullableNumber("mapThing", { rate: null }, "rate")).toBeNull();
		expect(nullableNumber("mapThing", { rate: 0 }, "rate")).toBe(0);
		expect(nullableNumber("mapThing", { rate: 85.5 }, "rate")).toBe(85.5);
		for (const bad of ["85", Number.NaN, -Infinity, false]) {
			expect(() => nullableNumber("mapThing", { rate: bad }, "rate")).toThrow(
				"mapThing: 'rate' is not a finite number",
			);
		}
	});

	it("reads a nullable numeric column from a number or a numeric string", () => {
		expect(nullableNumeric("mapThing", {}, "income")).toBeNull();
		expect(nullableNumeric("mapThing", { income: null }, "income")).toBeNull();
		expect(nullableNumeric("mapThing", { income: 5200.5 }, "income")).toBe(
			5200.5,
		);
		expect(nullableNumeric("mapThing", { income: "5200.50" }, "income")).toBe(
			5200.5,
		);
		expect(nullableNumeric("mapThing", { income: " 7 " }, "income")).toBe(7);
		for (const bad of ["", "   ", "n/a", Number.NaN, Infinity, true, {}]) {
			expect(() =>
				nullableNumeric("mapThing", { income: bad }, "income"),
			).toThrow(
				"mapThing: numeric field 'income' is neither a number nor a numeric string",
			);
		}
	});

	it("requires a NOT NULL numeric column, refusing an absent one", () => {
		expect(requireNumeric("mapThing", { count: 2 }, "count")).toBe(2);
		expect(requireNumeric("mapThing", { count: "12" }, "count")).toBe(12);
		for (const absent of [undefined, null]) {
			expect(() =>
				requireNumeric("mapThing", { count: absent }, "count"),
			).toThrow("mapThing: NOT NULL field 'count' missing");
		}
		expect(() => requireNumeric("mapThing", { count: "abc" }, "count")).toThrow(
			"mapThing: numeric field 'count' is neither a number nor a numeric string",
		);
	});

	it("requires a boolean for a NOT NULL boolean column", () => {
		expect(requireBoolean("mapThing", { active: true }, "active")).toBe(true);
		expect(requireBoolean("mapThing", { active: false }, "active")).toBe(false);
		for (const bad of [undefined, null, "true", 1, 0]) {
			expect(() =>
				requireBoolean("mapThing", { active: bad }, "active"),
			).toThrow("mapThing: NOT NULL field 'active' missing or non-boolean");
		}
	});
});

describe("toOneEmbed", () => {
	it("returns the embedded row, a copy", () => {
		const unit = { unit_number: "2B" };
		const embedded = toOneEmbed("m", { units: unit }, "units");
		expect(embedded).toEqual(unit);
		expect(embedded).not.toBe(unit);
	});

	it("is null when no parent row is visible", () => {
		expect(toOneEmbed("m", { units: null }, "units")).toBeNull();
	});

	it("throws when the select dropped the embed", () => {
		expect(() => toOneEmbed("m", {}, "units")).toThrow(
			"m: embed 'units' missing from PostgREST response",
		);
	});

	it("throws on a to-many shape or a scalar", () => {
		for (const value of [[{ unit_number: "2B" }], "2B", 1]) {
			expect(() => toOneEmbed("m", { units: value }, "units")).toThrow(
				"m: embed 'units' is not a single row in the PostgREST response",
			);
		}
	});
});
