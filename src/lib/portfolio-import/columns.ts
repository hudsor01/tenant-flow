/** What the import can read, and the names a landlord gives each column. */

import { matchKey } from "./cells";

export const IMPORT_FIELDS = [
	"property",
	"address",
	"city",
	"state",
	"zip",
	"type",
	"unit",
	"bedrooms",
	"bathrooms",
	"squareFeet",
	"rent",
	"tenant",
	"firstName",
	"lastName",
	"email",
	"phone",
	"leaseStart",
	"leaseEnd",
	"deposit",
	"dueDay",
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Each field's column in the file; a field left out isn't in the file. */
export type ColumnMap = Partial<Record<ImportField, number>>;

/** Names a column goes by, the best match first, as `matchKey` writes them. */
const NAMES: Record<ImportField, readonly string[]> = {
	property: ["property name", "property", "building name", "building", "name"],
	address: [
		"property address",
		"street address",
		"address line 1",
		"address line1",
		"address",
		"street",
		"full address",
	],
	city: ["city", "town"],
	state: ["state", "st"],
	zip: ["zip", "zip code", "zipcode", "postal code", "postal"],
	type: ["property type", "type", "building type"],
	unit: [
		"unit",
		"unit number",
		"unit no",
		"unit name",
		"unit id",
		"apt",
		"apartment",
		"apt number",
		"suite",
		"door",
	],
	bedrooms: [
		"bedrooms",
		"beds",
		"bed",
		"br",
		"bd",
		"bd ba",
		"br ba",
		"bed bath",
		"beds baths",
	],
	bathrooms: ["bathrooms", "baths", "bath", "ba"],
	squareFeet: ["square feet", "sq ft", "sqft", "sf", "square footage", "size"],
	rent: [
		"monthly rent",
		"rent",
		"rent amount",
		"current rent",
		"lease rent",
		"actual rent",
		"rent month",
		"rent mo",
		"market rent",
	],
	tenant: [
		"tenant name",
		"tenant",
		"tenants",
		"tenant names",
		"resident",
		"resident name",
		"lessee",
		"renter",
		"occupant",
	],
	firstName: ["first name", "tenant first name", "first"],
	lastName: ["last name", "tenant last name", "last", "surname"],
	email: ["email", "tenant email", "email address", "e mail"],
	phone: [
		"phone",
		"tenant phone",
		"phone number",
		"cell",
		"cell phone",
		"mobile",
		"telephone",
	],
	leaseStart: [
		"lease start",
		"lease start date",
		"start date",
		"start",
		"lease begin",
		"lease from",
		"move in",
		"move in date",
		"from",
	],
	leaseEnd: [
		"lease end",
		"lease end date",
		"end date",
		"end",
		"lease expiration",
		"lease expires",
		"expiration",
		"expiration date",
		"lease exp",
		"expires",
		"lease to",
		"to",
	],
	deposit: ["security deposit", "deposit", "sec dep", "deposit held"],
	dueDay: [
		"due day",
		"rent due day",
		"rent due",
		"payment day",
		"due date",
		"day due",
	],
};

/** Finds each field's column by its name. One column is used once. */
export function guessColumns(columns: readonly string[]): ColumnMap {
	const names = columns.map(matchKey);
	const map: ColumnMap = {};
	const used = new Set<number>();
	for (const field of IMPORT_FIELDS) {
		for (const name of NAMES[field]) {
			const at = names.findIndex(
				(candidate, index) => candidate === name && !used.has(index),
			);
			if (at === -1) continue;
			map[field] = at;
			used.add(at);
			break;
		}
	}
	return map;
}

/** The file names its properties, by name or by address. */
export const hasProperty = (map: ColumnMap) =>
	map.property !== undefined || map.address !== undefined;
