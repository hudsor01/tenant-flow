import { describe, expect, it } from "vitest";
import { asRow, nullableString, requireString } from "#lib/row-shape";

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
});
