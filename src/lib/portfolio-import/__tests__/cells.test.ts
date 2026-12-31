import { describe, expect, it } from "vitest";
import {
	isMonthToMonth,
	isVacant,
	looksLikeAddress,
	readAddress,
	readBathrooms,
	readDay,
	readDueDay,
	readName,
	readPropertyType,
	readRooms,
	readSquareFeet,
	readState,
	readUnit,
	readWholeDollars,
	readZip,
} from "../cells";

const table = <T>(read: (cell: string) => T, rows: [string, T][]) =>
	it.each(rows)("%s", (cell, expected) => {
		expect(read(cell)).toEqual(expected);
	});

describe("readDay", () => {
	table(readDay, [
		["3/1/2026", "2026-03-01"],
		["2026-03-01", "2026-03-01"],
		["Mar 1, 2026", "2026-03-01"],
		["September 30th 2026", "2026-09-30"],
		["1-Mar-26", "2026-03-01"],
		["Feb 30, 2026", null],
		["Smarch 1, 2026", null],
		["soon", null],
		["", null],
	]);
});

describe("readWholeDollars", () => {
	table(readWholeDollars, [
		["$1,250.00", 1250],
		["1250/mo", 1250],
		["1,250 per month", 1250],
		["0", 0],
		["1250.50", null],
		["-50", null],
		["call me", null],
		["", null],
	]);
});

describe("readDueDay", () => {
	table(readDueDay, [
		["1", 1],
		["1st", 1],
		["the 15th", 15],
		["3rd of the month", 3],
		["32", null],
		["0", null],
		["3/1/2026", null],
	]);
});

describe("readRooms", () => {
	table(readRooms, [
		["2", { bedrooms: 2, bathrooms: null }],
		["2/1", { bedrooms: 2, bathrooms: 1 }],
		["3bd/2.5ba", { bedrooms: 3, bathrooms: 2.5 }],
		["2 bed, 1 bath", { bedrooms: 2, bathrooms: 1 }],
		["Studio", { bedrooms: 0, bathrooms: null }],
		["two", null],
	]);
});

describe("bathrooms and square feet", () => {
	table(readBathrooms, [
		["1.5", 1.5],
		["2 baths", 2],
		["none", null],
	]);
	table(readSquareFeet, [
		["1,100 sq ft", 1100],
		["850sf", 850],
		["big", null],
	]);
});

describe("readState and readZip", () => {
	table(readState, [
		["tx", "TX"],
		["Texas", "TX"],
		["new york", "NY"],
		["Tex", null],
	]);
	table(readZip, [
		["78701", "78701"],
		["2139", "02139"],
		["78701-1234", "78701-1234"],
		["787", null],
	]);
});

describe("readAddress", () => {
	const place = { city: "Austin", state: "TX", zip: "78701" };
	const none = { city: null, state: null, zip: null };
	table(readAddress, [
		["12 Oak St", { street: "12 Oak St", unit: null, ...none }],
		["12 Oak St Apt 2B", { street: "12 Oak St", unit: "2B", ...none }],
		["12 Oak St #4", { street: "12 Oak St", unit: "4", ...none }],
		[
			"12 Oak St, Austin, TX 78701",
			{ street: "12 Oak St", unit: null, ...place },
		],
		[
			"12 Oak St, Austin TX 78701",
			{ street: "12 Oak St", unit: null, ...place },
		],
		[
			"12 Oak St, Unit 3, Austin, Texas, 78701, USA",
			{ street: "12 Oak St", unit: "3", ...place },
		],
		[
			"9 Elm Ave, Santa Fe, New Mexico 87501",
			{
				street: "9 Elm Ave",
				unit: null,
				city: "Santa Fe",
				state: "NM",
				zip: "87501",
			},
		],
		[
			"9 Elm Ave, Santa Fe New Mexico 87501",
			{
				street: "9 Elm Ave",
				unit: null,
				city: "Santa Fe",
				state: "NM",
				zip: "87501",
			},
		],
		// The number is the street's, not a ZIP.
		["Highway 12345", { street: "Highway 12345", unit: null, ...none }],
	]);
});

describe("text cells", () => {
	table(looksLikeAddress, [
		["12 Oak St", true],
		["12B Oak St", true],
		["Oak Street Duplex", false],
		["12", false],
	]);
	table(readUnit, [
		["Unit 2", "2"],
		["#2", "2"],
		["Apt. 4B", "4B"],
		["Upstairs", "Upstairs"],
		["Unity", "Unity"],
		["Unit", "Unit"],
	]);
	table(isVacant, [
		["VACANT", true],
		["(empty)", true],
		["-", true],
		["Vacant (painting)", true],
		["VACANT - ready 1/15", true],
		["Vacant 12/1", true],
		["Available Jan 1", true],
		["Currently vacant", true],
		["n/a", true],
		["Vacant Smith", false],
		["Vacanti Jo", false],
		["None Such", false],
	]);
	table(isMonthToMonth, [
		["MTM", true],
		["month-to-month", true],
		["2027", false],
	]);
	table(readName, [
		["Jordan Lee", { first: "Jordan", last: "Lee" }],
		["Lee, Jordan", { first: "Jordan", last: "Lee" }],
		["Mary Ann Lee", { first: "Mary Ann", last: "Lee" }],
		["Pat & Sam Lee", { first: "Pat & Sam", last: "Lee" }],
		["Acme", { first: "Acme", last: null }],
	]);
	table(readPropertyType, [
		["SINGLE_FAMILY", "SINGLE_FAMILY"],
		["Single family home", "SINGLE_FAMILY"],
		["Townhouse", "TOWNHOUSE"],
		["Duplex", "MULTI_UNIT"],
		["Multi-Family", "MULTI_UNIT"],
		["Apartment building", "APARTMENT"],
		["condo", "CONDO"],
		["castle", null],
	]);
});
