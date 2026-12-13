/**
 * The typed `properties` boundary (66.4-22 review cycle 5): the property
 * reads and writes map each row instead of casting `data as Property[]`.
 */
import { describe, expect, it } from "vitest";
import {
	mapPropertyNameSnapshot,
	mapPropertyRow,
	mapPropertySelectOption,
} from "./property-mappers";

const ROW = {
	id: "00000000-0000-4000-8000-0000000000c1",
	owner_user_id: "00000000-0000-4000-8000-0000000000aa",
	name: "Maple Court",
	address_line1: "1 Main St",
	address_line2: null,
	city: "Austin",
	state: "TX",
	postal_code: "78701",
	country: "US",
	property_type: "SINGLE_FAMILY",
	status: "active",
	date_sold: null,
	sale_price: null,
	acquisition_cost: 250000,
	acquisition_date: "2020-05-01",
	created_at: "2026-01-01T00:00:00Z",
	updated_at: null,
};

describe("mapPropertyRow", () => {
	it("maps every selected column and leaves out the search vector", () => {
		expect(mapPropertyRow({ ...ROW, search_vector: "'maple':1" })).toEqual({
			...ROW,
			search_vector: null,
		});
	});

	it.each(["id", "owner_user_id", "name", "city", "postal_code"])(
		"throws on a missing NOT NULL %s",
		(field) => {
			const { [field as keyof typeof ROW]: _dropped, ...rest } = ROW;
			expect(() => mapPropertyRow(rest)).toThrow(field);
		},
	);

	it("throws on a status outside properties_status_check", () => {
		expect(() => mapPropertyRow({ ...ROW, status: "archived" })).toThrow(
			"invalid status 'archived'",
		);
	});

	it("throws on a non-numeric money column and a non-object row", () => {
		expect(() =>
			mapPropertyRow({ ...ROW, acquisition_cost: "250000" }),
		).toThrow("acquisition_cost");
		expect(() => mapPropertyRow(null)).toThrow("expected a row object");
		expect(() => mapPropertyRow([ROW])).toThrow("expected a row object");
	});
});

describe("mapPropertySelectOption", () => {
	it("maps the picker's columns only", () => {
		expect(mapPropertySelectOption(ROW)).toEqual({
			id: ROW.id,
			name: "Maple Court",
			address_line1: "1 Main St",
			city: "Austin",
			state: "TX",
		});
	});

	it("throws on a missing name", () => {
		const { name: _name, ...rest } = ROW;
		expect(() => mapPropertySelectOption(rest)).toThrow("name");
	});
});

// 66.4-22 review cycle 17: the deleted-property filter options are mapped at
// the boundary, as the picker's are.
describe("mapPropertyNameSnapshot", () => {
	it("maps the id and name only", () => {
		expect(mapPropertyNameSnapshot(ROW)).toEqual({
			id: ROW.id,
			name: "Maple Court",
		});
	});

	it("throws on a missing or null name", () => {
		const { name: _name, ...rest } = ROW;
		expect(() => mapPropertyNameSnapshot(rest)).toThrow("name");
		expect(() => mapPropertyNameSnapshot({ ...ROW, name: null })).toThrow(
			"name",
		);
	});
});
