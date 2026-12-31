import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
	TEMPLATE_COLUMNS,
	TEMPLATE_ROWS,
} from "#components/portfolio-import/import-template";
import {
	type AccountRecords,
	buildPortfolio,
	countNew,
	NO_GAPS_FILLED,
} from "../build-portfolio";
import { guessColumns, IMPORT_FIELDS } from "../columns";
import { readSheetFile, type SheetTable } from "../read-sheet";

const TODAY = "2026-12-30";
const EMPTY: AccountRecords = {
	properties: [],
	units: [],
	tenants: [],
	leasedUnitIds: [],
};

const open = (text: string) => readSheetFile(new File([text], "rentals.csv"));

async function csv(text: string): Promise<SheetTable> {
	const result = await open(text);
	if (!result.ok) throw new Error(result.message);
	return result.table;
}

function build(
	table: SheetTable,
	{ gaps = NO_GAPS_FILLED, records = EMPTY } = {},
) {
	return buildPortfolio({
		table,
		map: table.guess,
		gaps,
		records,
		today: TODAY,
	});
}

/** A landlord's own rent roll: a title, names once, a total at the bottom. */
const OWN_SHEET = `Rent roll December,,,,,,
,,,,,,
Property,Address,Apt,Tenant,Rent,Lease Start,Lease Exp
Oak Duplex,"12 Oak St, Austin, Texas 78701",A,"Lee, Jordan","$1,450.00",3/1/2025,2/28/2026
,,B,Vacant,"$1,400.00",,
Elm House,"9 Elm Ave, Austin, TX 78702",,Sam Park,$2000,Jun 1 2026,5/31/2027
Total,,,,"$4,850.00",,`;

const ownSheet = await csv(OWN_SHEET);

describe("a landlord's own spreadsheet", () => {
	const plan = build(ownSheet);

	it("adds each property once, with its address read from one cell", async () => {
		expect(plan.properties).toEqual([
			{
				id: null,
				name: "Oak Duplex",
				address_line1: "12 Oak St",
				city: "Austin",
				state: "TX",
				postal_code: "78701",
				property_type: "MULTI_UNIT",
			},
			expect.objectContaining({
				name: "Elm House",
				postal_code: "78702",
				property_type: "SINGLE_FAMILY",
			}),
		]);
	});

	it("gives a unit named only on its own row to the property above", async () => {
		expect(
			plan.units.map(({ property, unit_number, rent_amount }) => [
				property,
				unit_number,
				rent_amount,
			]),
		).toEqual([
			[0, "A", 1450],
			[0, "B", 1400],
			[1, "Main House", 2000],
		]);
	});

	it("adds no tenant for a vacant unit and none for the total row", async () => {
		expect(
			plan.tenants.map(({ first_name, last_name }) => [first_name, last_name]),
		).toEqual([
			["Jordan", "Lee"],
			["Sam", "Park"],
		]);
		expect(plan.leases.map(({ unit, tenant }) => [unit, tenant])).toEqual([
			[0, 0],
			[2, 1],
		]);
		expect(plan.leftOut).toEqual([]);
	});

	it("keeps a tenant who stayed past the lease, month to month, and says so", async () => {
		expect(plan.leases[0]).toMatchObject({
			start_date: "2025-03-01",
			end_date: null,
		});
		expect(plan.leases[1]).toMatchObject({
			start_date: "2026-06-01",
			end_date: "2027-05-31",
		});
		expect(plan.notes).toEqual([
			{ line: 4, text: expect.stringContaining("month to month") },
		]);
	});
});

describe("reading the file", () => {
	it("reads the template it offers", async () => {
		const table = await csv(
			[TEMPLATE_COLUMNS, ...TEMPLATE_ROWS].map((r) => r.join(",")).join("\n"),
		);
		expect(Object.keys(table.guess)).toHaveLength(TEMPLATE_COLUMNS.length);
		const plan = build(table);
		expect([plan.units.length, plan.leases.length]).toEqual([2, 1]);
		expect([plan.leftOut, plan.notes]).toEqual([[], []]);
	});

	it("reads Excel dates, amounts and ZIP codes, from the right sheet", async () => {
		const book = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			book,
			XLSX.utils.aoa_to_sheet([["Notes"], ["Call the plumber"]]),
			"Notes",
		);
		const sheet = XLSX.utils.aoa_to_sheet([
			["Address", "City", "State", "Zip", "Rent", "Tenant", "Start Date"],
			["5 Main St", "Boston", "MA", 2139, 1800, "Al Diaz", 46082],
		]);
		sheet["D2"].z = "00000";
		sheet["E2"].z = "$#,##0";
		sheet["G2"].z = "m/d/yy";
		XLSX.utils.book_append_sheet(book, sheet, "Units");
		const result = await readSheetFile(
			new File(
				[XLSX.write(book, { type: "array", bookType: "xlsx" })],
				"Rentals.XLSX",
			),
		);
		if (!result.ok) throw new Error(result.message);
		expect(result.table.sheet).toBe("Units");
		const plan = build(result.table);
		expect(plan.properties[0]?.postal_code).toBe("02139");
		expect(plan.leases[0]).toMatchObject({
			start_date: "2026-03-01",
			rent_amount: 1800,
		});
	});

	it("refuses a file with nothing in it, and one that is too long", async () => {
		expect((await open("Property,Rent")).ok).toBe(false);
		expect((await open("")).ok).toBe(false);
		const rows = (n: number) =>
			`Property,Rent\n${Array.from({ length: n }, (_, i) => `P${i},1`).join("\n")}`;
		expect((await open(rows(250))).ok).toBe(true);
		expect((await open(rows(251))).ok).toBe(false);
	});

	it("leaves the columns to the owner when it knows none of them", async () => {
		const table = await csv("aa,bb\n1,2");
		expect(table.guess).toEqual({});
		expect(table.columns).toEqual(["aa", "bb"]);
	});

	it("knows every field by the first of its names, one column each", async () => {
		expect(guessColumns(["Name", "Property Name"]).property).toBe(1);
		const all = guessColumns([
			"Property",
			"Address",
			"City",
			"State",
			"Zip",
			"Type",
			"Unit",
			"Beds",
			"Baths",
			"Sq Ft",
			"Rent",
			"Tenant",
			"First Name",
			"Last Name",
			"Email",
			"Phone",
			"Lease Start",
			"Lease End",
			"Deposit",
			"Due Day",
		]);
		expect(IMPORT_FIELDS.map((field) => all[field])).toEqual(
			IMPORT_FIELDS.map((_, index) => index),
		);
	});
});

const HEAD =
	"Property,Address,City,State,Zip,Unit,Rent,Tenant,Email,Phone,Lease Start,Lease End,Deposit,Due Day";
const row = (rest: string) => `${HEAD}\n${rest}`;

describe("rows with a problem", () => {
	it("says why a row is left out", async () => {
		const plan = build(
			await csv(
				row(
					[
						"P,1 Oak St,Reno,NV,89501,1,1200.50,,,,,,,",
						"P,1 Oak St,Reno,NV,89501,2,1200,,,,,,,",
						"P,1 Oak St,Reno,NV,89501,Unit 2,1300,,,,,,,",
						"P,1 Oak St,Reno,NV,89501,,1300,,,,,,,",
						"Q,,,,,1,900,,,,,,,",
					].join("\n"),
				),
			),
		);
		expect(plan.units.map(({ unit_number }) => unit_number)).toEqual(["2"]);
		expect(plan.leftOut).toEqual([
			{ line: 2, text: expect.stringContaining("whole dollar") },
			{ line: 4, text: expect.stringContaining("already on row 3") },
			{ line: 5, text: expect.stringContaining("needs a unit number") },
			{ line: 6, text: expect.stringContaining("no address") },
		]);
	});

	it("keeps the row and says what it couldn't read", async () => {
		const plan = build(
			await csv(
				row(
					"P,1 Oak St,Reno,NV,89501,1,1200,Jo Lee,jo at mail,12,1/1/2026,whenever,half,sometime",
				),
			),
		);
		expect(plan.tenants[0]).toMatchObject({ email: null, phone: null });
		expect(plan.leases[0]).toMatchObject({
			end_date: null,
			security_deposit: 0,
			payment_day: 1,
		});
		expect(plan.notes).toHaveLength(5);
	});

	it("asks for a place or a start date only when the file has none", async () => {
		const table = await csv("Address,Unit,Rent,Tenant\n1 Oak St,1,1200,Jo Lee");
		const before = build(table);
		expect(before.gaps.place).toBe(true);
		expect(before.leftOut).toEqual([
			{
				line: 2,
				text: expect.stringContaining(
					"no city TenantFlow can read. Fill it in above.",
				),
			},
		]);
		const after = build(table, {
			gaps: {
				city: "Reno",
				state: "NV",
				zip: "89501",
				leaseStart: "2026-02-01",
			},
		});
		expect(after.gaps).toEqual({ place: true, leaseStart: true });
		expect(after.leases[0]?.start_date).toBe("2026-02-01");
		expect(build(await csv(OWN_SHEET)).gaps).toEqual({
			place: false,
			leaseStart: false,
		});
	});

	it("adds a tenant without a lease when there is no start date", async () => {
		const plan = build(
			await csv(row("P,1 Oak St,Reno,NV,89501,1,1200,Jo Lee,,,,,,")),
		);
		expect([plan.tenants.length, plan.leases.length]).toEqual([1, 0]);
		expect(plan.notes[0]?.text).toContain("without a lease");
	});
});

const file = await csv(
	row(
		[
			"Oak,1 Oak St,Reno,NV,89501,Unit 1,1200,Jo Lee,jo@example.com,,1/1/2026,,,",
			"Oak,1 Oak St,Reno,NV,89501,2,1300,Al Ray,al@example.com,,1/1/2026,,,",
		].join("\n"),
	),
);

describe("what the account already has", () => {
	const property = {
		id: "p1",
		name: "Oak Fourplex",
		address_line1: "1 Oak St.",
		postal_code: "89501",
	};
	const unit = {
		id: "u1",
		property_id: "p1",
		unit_number: "1",
		rent_amount: 1100,
	};
	const tenant = {
		id: "t1",
		name: "Al Ray",
		first_name: "Al",
		last_name: "Ray",
		email: "AL@example.com",
	};

	it("adds only what is new", async () => {
		const plan = build(file, {
			records: {
				properties: [property],
				units: [unit],
				tenants: [tenant],
				leasedUnitIds: ["u1"],
			},
		});
		expect(plan.properties).toMatchObject([{ id: "p1", name: "Oak Fourplex" }]);
		expect(plan.units.map(({ id }) => id)).toEqual(["u1", null]);
		expect(plan.tenants.map(({ id }) => id)).toEqual(["t1"]);
		expect(plan.leases).toHaveLength(1);
	});

	it("adds nothing the second time", async () => {
		const plan = build(file, {
			records: {
				properties: [property],
				units: [unit, { ...unit, id: "u2", unit_number: "2" }],
				tenants: [tenant],
				leasedUnitIds: ["u1", "u2"],
			},
		});
		expect([
			countNew(plan.properties),
			countNew(plan.units),
			countNew(plan.tenants),
			plan.leases.length,
		]).toEqual([0, 0, 0, 0]);
	});

	it("doesn't take another person with the same name, or another address", async () => {
		const plan = build(file, {
			records: {
				...EMPTY,
				properties: [{ ...property, postal_code: "10001" }],
				tenants: [{ ...tenant, email: "other@example.com" }],
			},
		});
		expect(countNew(plan.properties)).toBe(1);
		expect(countNew(plan.tenants)).toBe(2);
	});

	it("puts one tenant with two units on both leases", async () => {
		const plan = build(
			await csv(
				row(
					[
						"Oak,1 Oak St,Reno,NV,89501,1,1200,Jo Lee,,,1/1/2026,,,",
						",,,,,2,1300,Jo Lee,,,1/1/2026,,,",
					].join("\n"),
				),
			),
		);
		expect(plan.tenants).toHaveLength(1);
		expect(plan.leases.map(({ tenant: at }) => at)).toEqual([0, 0]);
	});
});
