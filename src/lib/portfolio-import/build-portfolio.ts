/**
 * Turns a spreadsheet's rows into the properties, units, tenants and leases to
 * add (IMPORT-03, IMPORT-04, IMPORT-06). One row is one unit. Pure: the screen
 * shows what this returns, and saving sends the same thing.
 *
 * Nothing is guessed in silence. A row that can't be saved is in `leftOut`
 * with the reason, and anything saved differently from what the cell says is
 * in `notes`. What the account already has is matched, not added again.
 */

import type { PropertyType } from "#lib/constants/status-types";
import { SINGLE_UNIT_PROPERTY_TYPES } from "#lib/constants/status-types";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import { emailSchema, phoneSchema } from "#lib/validation/common";
import {
	type Address,
	isMonthToMonth,
	isVacant,
	looksLikeAddress,
	matchKey,
	oneLine,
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
} from "./cells";
import type { ColumnMap, ImportField } from "./columns";
import type { SheetLine, SheetTable } from "./read-sheet";

/** What the owner fills in for rows the file leaves blank. */
export interface FileGaps {
	city: string;
	state: string;
	zip: string;
	/** `YYYY-MM-DD`, or "" while not chosen. */
	leaseStart: string;
}

export const NO_GAPS_FILLED: FileGaps = {
	city: "",
	state: "",
	zip: "",
	leaseStart: "",
};

/** The account's records the rows are matched against. */
export interface AccountRecords {
	properties: {
		id: string;
		name: string;
		address_line1: string;
		postal_code: string;
	}[];
	units: {
		id: string;
		property_id: string;
		unit_number: string | null;
		rent_amount: number;
	}[];
	tenants: {
		id: string;
		name: string | null;
		first_name: string | null;
		last_name: string | null;
		email: string | null;
	}[];
	/** Every lease not deleted, the ended ones too. */
	leases: {
		unit_id: string;
		lease_status: string;
		start_date: string;
		end_date: string | null;
		rent_amount: number;
		primary_tenant_id: string | null;
	}[];
}

/** An `id` is a record the account has; null is one to add. */
export interface PlannedProperty {
	id: string | null;
	name: string;
	address_line1: string;
	city: string;
	state: string;
	postal_code: string;
	property_type: PropertyType;
}

export interface PlannedUnit {
	id: string | null;
	/** Index in `properties`. */
	property: number;
	unit_number: string;
	bedrooms: number | null;
	bathrooms: number | null;
	square_feet: number | null;
	rent_amount: number;
}

export interface PlannedTenant {
	id: string | null;
	first_name: string;
	last_name: string | null;
	email: string | null;
	phone: string | null;
}

export interface PlannedLease {
	/** Index in `units`. */
	unit: number;
	/** Index in `tenants`. */
	tenant: number;
	start_date: string;
	end_date: string | null;
	rent_amount: number;
	security_deposit: number;
	payment_day: number;
}

export interface LineNote {
	line: number;
	text: string;
}

export interface Portfolio {
	properties: PlannedProperty[];
	units: PlannedUnit[];
	tenants: PlannedTenant[];
	leases: PlannedLease[];
	/** Rows not saved, and why. */
	leftOut: LineNote[];
	/** Rows saved, with something the file doesn't say or can't say. */
	notes: LineNote[];
	/** What the owner can fill in for the rows that lack it. */
	gaps: { place: boolean; leaseStart: boolean };
}

/** How many of a list are new to the account. */
export const countNew = (records: readonly { id: string | null }[]) =>
	records.filter(({ id }) => id === null).length;

const MAX_NAME = 100;
const MAX_UNIT = 20;
const TOTAL_ROW = /^(grand |sub ?)?totals?\b/i;
/** The columns that say a row is a unit and not only a property's heading. */
const UNIT_FIELDS: readonly ImportField[] = [
	"unit",
	"tenant",
	"firstName",
	"lastName",
	"rent",
	"bedrooms",
	"bathrooms",
	"squareFeet",
	"leaseStart",
];

interface Row {
	line: number;
	get: (field: ImportField) => string;
	/** The unit written in the address, when there is no unit column value. */
	addressUnit: string | null;
}

interface Group {
	name: string;
	address: Address | null;
	city: string;
	state: string;
	zip: string;
	type: string;
	rows: Row[];
	line: number;
}

type KnownProperty = AccountRecords["properties"][number];
type KnownLease = AccountRecords["leases"][number];

const atAddress = (
	records: AccountRecords,
	street: string,
	zip: string | null,
): KnownProperty[] =>
	records.properties.filter(
		(known) =>
			matchKey(known.address_line1) === matchKey(street) &&
			(!zip || known.postal_code.slice(0, 5) === zip.slice(0, 5)),
	);

/** Rows of one property together, each property where it first appears. */
function groupRows(
	lines: readonly SheetLine[],
	map: ColumnMap,
	records: AccountRecords,
	leftOut: LineNote[],
): Group[] {
	const groups: Group[] = [];
	let current: Group | null = null;
	for (const { line, cells } of lines) {
		const get = (field: ImportField) => {
			const at = map[field];
			return at === undefined ? "" : oneLine(cells[at] ?? "");
		};
		const values = Object.keys(map).map((field) => get(field as ImportField));
		const firstCell = cells.map(oneLine).find((cell) => cell !== "") ?? "";
		if (values.every((value) => value === "") || TOTAL_ROW.test(firstCell)) {
			continue;
		}

		const name = get("property");
		const addressCell = get("address") || (looksLikeAddress(name) ? name : "");
		const address = addressCell ? readAddress(addressCell) : null;
		let group: Group | null | undefined = current;
		const sameName = (known: Group) => matchKey(known.name) === matchKey(name);
		if (address) {
			const zip = address.zip || readZip(get("zip"));
			// The account can have two properties at one address; only then do
			// their names keep the rows apart.
			const byName =
				name !== "" &&
				name !== addressCell &&
				atAddress(records, address.street, zip).length > 1;
			group = groups.find(
				(known) =>
					known.address &&
					matchKey(known.address.street) === matchKey(address.street) &&
					(!known.zip || !zip || known.zip === zip) &&
					(!byName || sameName(known)),
			);
		} else if (name && !(current && sameName(current))) {
			// Two properties can share a name: the row belongs to the one above it.
			group = groups.filter(sameName).at(-1);
		}
		if (!group) {
			if (!name && !address) {
				leftOut.push({ line, text: "It has no property name or address." });
				continue;
			}
			group = {
				name: name && name !== addressCell ? name : "",
				address,
				city: "",
				state: "",
				zip: "",
				type: "",
				rows: [],
				line,
			};
			groups.push(group);
		}
		current = group;
		group.city ||= get("city") || address?.city || "";
		group.state ||= readState(get("state")) ?? address?.state ?? "";
		group.zip ||= readZip(get("zip")) ?? address?.zip ?? "";
		group.type ||= get("type");
		if (UNIT_FIELDS.some((field) => get(field) !== "") || address?.unit) {
			group.rows.push({ line, get, addressUnit: address?.unit ?? null });
		}
	}
	return groups;
}

/** The account's property, undefined when it has none, or why it can't tell. */
function matchProperty(
	{ address, name, zip }: Group,
	records: AccountRecords,
): KnownProperty | string | undefined {
	const named = (known: KnownProperty) =>
		matchKey(known.name) === matchKey(name);
	if (address) {
		const there = atAddress(records, address.street, zip);
		if (there.length < 2) return there[0];
		const byName = there.filter(named);
		return byName.length === 1
			? byName[0]
			: `You have ${formatCount(there.length, "property", "properties")} at "${address.street}". Give the row the exact name of one of them.`;
	}
	const byName = records.properties.filter(named);
	return byName.length < 2
		? byName[0]
		: `You have ${formatCount(byName.length, "property", "properties")} named "${name}". Add the street address to the row.`;
}

const LIVE_STATUSES = ["active", "pending_signature", "draft"];

const nameOf = (tenant: {
	first_name: string | null;
	last_name: string | null;
	name?: string | null;
}) =>
	oneLine(`${tenant.first_name ?? ""} ${tenant.last_name ?? ""}`) ||
	(tenant.name ?? "");

/**
 * Why a unit the account has gets no new lease from its row, with what the
 * file says differently; null when the row's lease is new.
 */
function leaseInAccount(
	row: Row,
	leases: readonly KnownLease[],
	{
		records,
		rent,
		start,
	}: { records: AccountRecords; rent: number | null; start: string },
): { rent: number | null; notes: string[] } | null {
	const tenant = readTenant(row, []);
	const holderOf = (lease: KnownLease) => {
		const holder = records.tenants.find(
			({ id }) => id === lease.primary_tenant_id,
		);
		return holder ? nameOf(holder) : "";
	};
	const sameTenant = (lease: KnownLease) =>
		tenant !== null && matchKey(holderOf(lease)) === matchKey(nameOf(tenant));

	const live = LIVE_STATUSES.flatMap((status) =>
		leases.filter(({ lease_status }) => lease_status === status),
	)[0];
	if (live) {
		const holder = holderOf(live);
		const notes: string[] = [];
		if (rent !== null && rent !== live.rent_amount) {
			notes.push(
				`The lease in your account is ${formatCurrency(live.rent_amount)} a month and the file says ${formatCurrency(rent)}. The import doesn't change it.`,
			);
		}
		if (holder && (tenant ? !sameTenant(live) : isVacant(row.get("tenant")))) {
			notes.push(
				`The lease in your account is with ${holder} and the file says ${tenant ? nameOf(tenant) : "vacant"}. The import doesn't change it.`,
			);
		}
		return { rent: live.rent_amount, notes };
	}

	// The file describes a lease that has since ended here: it isn't new.
	const over = leases.find(
		(lease) =>
			tenant !== null &&
			start !== "" &&
			(lease.end_date === null || start < lease.end_date) &&
			(sameTenant(lease) || lease.start_date === start),
	);
	if (!over) return null;
	return {
		rent: null,
		notes: [
			`This lease ended${over.end_date ? ` ${formatDate(over.end_date)}` : ""} in your account, so it isn't added again. If the tenant stayed, add a new lease.`,
		],
	};
}

export function buildPortfolio({
	table,
	map,
	gaps,
	records,
	today,
}: {
	table: SheetTable;
	map: ColumnMap;
	gaps: FileGaps;
	records: AccountRecords;
	/** The owner's local day, `YYYY-MM-DD`. */
	today: string;
}): Portfolio {
	const plan: Portfolio = {
		properties: [],
		units: [],
		tenants: [],
		leases: [],
		leftOut: [],
		notes: [],
		gaps: { place: false, leaseStart: false },
	};
	const { leftOut, notes } = plan;

	for (const group of groupRows(table.lines, map, records, leftOut)) {
		const known = matchProperty(group, records);
		const lines = group.rows.length > 0 ? group.rows : [group];
		if (typeof known === "string") {
			leftOut.push(...lines.map(({ line }) => ({ line, text: known })));
			continue;
		}
		const street = group.address?.street ?? "";
		const place = {
			city: group.city || gaps.city.trim(),
			state: group.state || gaps.state,
			zip: group.zip || gaps.zip.trim(),
		};
		const label = group.name || street;
		if (!known) {
			if (!group.city || !group.state || !group.zip) {
				if (street) plan.gaps.place = true;
			}
			const missing = !street
				? "address"
				: !place.city
					? "city"
					: !place.state
						? "state"
						: readZip(place.zip) === null
							? "ZIP code"
							: null;
			if (missing || street.length < 5 || label.length > MAX_NAME) {
				const text = missing
					? `"${label}" has no ${missing} TenantFlow can read.${missing === "address" ? "" : " Fill it in above."}`
					: street.length < 5
						? `"${street}" is too short for a street address.`
						: "The property's name is longer than 100 characters.";
				leftOut.push(...lines.map(({ line }) => ({ line, text })));
				continue;
			}
		}

		const type = readPropertyType(group.type);
		if (group.type && !type && !known) {
			notes.push({
				line: group.line,
				text: `"${group.type}" isn't a property type here, so it is set from the number of units.`,
			});
		}
		const propertyType =
			type ?? (group.rows.length > 1 ? "MULTI_UNIT" : "SINGLE_FAMILY");
		const property = plan.properties.length;
		plan.properties.push({
			id: known?.id ?? null,
			name: known?.name ?? (label.length < 2 ? street : label),
			address_line1: known?.address_line1 ?? street,
			city: place.city,
			state: place.state,
			postal_code: readZip(place.zip) ?? "",
			property_type: propertyType,
		});

		const knownUnits = known
			? records.units.filter((unit) => unit.property_id === known.id)
			: [];
		const seen = new Map<string, number>();
		for (const row of group.rows) {
			const { line, get } = row;
			const written = readUnit(get("unit")) || row.addressUnit || "";
			if (!written && group.rows.length > 1) {
				leftOut.push({
					line,
					text: `"${label}" is on ${formatCount(group.rows.length, "row")}, so each needs a unit number.`,
				});
				continue;
			}
			const onlyUnit =
				!written && knownUnits.length === 1 ? knownUnits[0] : undefined;
			const unitNumber =
				written ||
				(SINGLE_UNIT_PROPERTY_TYPES.includes(propertyType)
					? "Main House"
					: "1");
			if (unitNumber.length > MAX_UNIT) {
				leftOut.push({
					line,
					text: `The unit number is longer than ${formatCount(MAX_UNIT, "character")}.`,
				});
				continue;
			}
			const unitKey = matchKey(readUnit(unitNumber));
			const earlier = seen.get(unitKey);
			if (earlier !== undefined) {
				leftOut.push({
					line,
					text: `Unit ${unitNumber} is already on row ${earlier}. Each unit takes one row; add another tenant to the lease afterward.`,
				});
				continue;
			}
			const knownUnit =
				onlyUnit ??
				knownUnits.find(
					(unit) => matchKey(readUnit(unit.unit_number ?? "")) === unitKey,
				);

			const rentCell = get("rent");
			const rent = readWholeDollars(rentCell);
			if (rentCell && rent === null && !isVacant(rentCell)) {
				leftOut.push({
					line,
					text: `The rent "${rentCell}" isn't a whole dollar amount.`,
				});
				continue;
			}
			seen.set(unitKey, line);
			if (!rentCell && !knownUnit) {
				notes.push({ line, text: "It has no rent, so the unit is set to $0." });
			}

			const had = knownUnit
				? leaseInAccount(
						row,
						records.leases.filter(({ unit_id }) => unit_id === knownUnit.id),
						{
							records,
							rent,
							start: readDay(get("leaseStart")) ?? gaps.leaseStart,
						},
					)
				: null;
			const unit = plan.units.length;
			plan.units.push({
				id: knownUnit?.id ?? null,
				property,
				unit_number: knownUnit?.unit_number ?? unitNumber,
				...readUnitDetails(row, knownUnit ? [] : notes),
				// A unit the account has keeps its rent, so that is what is shown.
				rent_amount: had?.rent ?? knownUnit?.rent_amount ?? rent ?? 0,
			});
			if (had) {
				notes.push(...had.notes.map((text) => ({ line, text })));
				continue;
			}

			const tenant = readTenant(row, notes);
			if (!tenant) {
				if (knownUnit && rent !== null && rent !== knownUnit.rent_amount) {
					notes.push({
						line,
						text: `The unit's rent in your account is ${formatCurrency(knownUnit.rent_amount)} and the file says ${formatCurrency(rent)}. The import doesn't change it.`,
					});
				}
				continue;
			}
			const tenantIndex = placeTenant(plan.tenants, tenant, records);
			const lease = readLease(
				row,
				{ gaps, today, rent: rent ?? knownUnit?.rent_amount ?? 0 },
				plan,
			);
			if (lease) plan.leases.push({ unit, tenant: tenantIndex, ...lease });
		}
	}
	return plan;
}

function readUnitDetails(
	{ line, get }: Row,
	notes: LineNote[],
): Pick<PlannedUnit, "bedrooms" | "bathrooms" | "square_feet"> {
	const unread = (what: string, cell: string) =>
		notes.push({
			line,
			text: `${what} "${cell}" can't be read, so it's blank.`,
		});
	const roomsCell = get("bedrooms");
	const rooms = roomsCell ? readRooms(roomsCell) : null;
	let bedrooms = rooms?.bedrooms ?? null;
	if (
		roomsCell &&
		(bedrooms === null || !Number.isInteger(bedrooms) || bedrooms > 20)
	) {
		unread("Bedrooms", roomsCell);
		bedrooms = null;
	}
	const bathsCell = get("bathrooms");
	let bathrooms = bathsCell
		? readBathrooms(bathsCell)
		: (rooms?.bathrooms ?? null);
	if (bathsCell && (!bathrooms || bathrooms > 20)) {
		unread("Bathrooms", bathsCell);
		bathrooms = null;
	}
	const feetCell = get("squareFeet");
	let squareFeet = feetCell ? readSquareFeet(feetCell) : null;
	if (feetCell && (!squareFeet || squareFeet > 50_000)) {
		unread("Square feet", feetCell);
		squareFeet = null;
	}
	return { bedrooms, bathrooms: bathrooms || null, square_feet: squareFeet };
}

function readTenant({ line, get }: Row, notes: LineNote[]) {
	const whole = get("tenant");
	const first = get("firstName");
	const last = get("lastName");
	const name = first || last ? oneLine(`${first} ${last}`) : whole;
	if (!name || isVacant(name)) return null;
	const parts =
		first || last
			? { first: first || last, last: first ? last : "" }
			: readName(whole);
	if (name.length > MAX_NAME) {
		notes.push({
			line,
			text: "The tenant's name is longer than 100 characters, so the unit is added without a tenant.",
		});
		return null;
	}
	const emailCell = get("email");
	const email = emailSchema.safeParse(emailCell);
	if (emailCell && !email.success) {
		notes.push({
			line,
			text: `"${emailCell}" isn't one email address, so it's blank.`,
		});
	}
	const phoneCell = get("phone").replace(/\./g, "-");
	const phone = phoneSchema.safeParse(phoneCell);
	if (phoneCell && !phone.success) {
		notes.push({
			line,
			text: `"${phoneCell}" isn't one phone number, so it's blank.`,
		});
	}
	return {
		id: null,
		first_name: parts.first,
		last_name: parts.last || null,
		email: email.success ? email.data : null,
		phone: phone.success ? phone.data : null,
	};
}

const fullName = (tenant: {
	first_name: string | null;
	last_name: string | null;
}) => matchKey(`${tenant.first_name ?? ""} ${tenant.last_name ?? ""}`);

/**
 * The tenant's index in the list: someone the account or an earlier row has,
 * or a new one. A name matches only where the emails don't disagree; an email
 * matches only with the name, since a couple can share one.
 */
function placeTenant(
	tenants: PlannedTenant[],
	tenant: PlannedTenant,
	records: AccountRecords,
): number {
	const same = (other: {
		first_name: string | null;
		last_name: string | null;
		name?: string | null;
		email: string | null;
	}) =>
		(fullName(other) || matchKey(other.name)) === fullName(tenant) &&
		(!other.email ||
			!tenant.email ||
			other.email.toLowerCase() === tenant.email.toLowerCase());
	const earlier = tenants.findIndex(same);
	if (earlier !== -1) return earlier;
	const known = records.tenants.filter(same);
	tenants.push({
		...tenant,
		id: known.length === 1 ? (known[0]?.id ?? null) : null,
	});
	return tenants.length - 1;
}

function readLease(
	{ line, get }: Row,
	{ gaps, today, rent }: { gaps: FileGaps; today: string; rent: number },
	plan: Portfolio,
): Omit<PlannedLease, "unit" | "tenant"> | null {
	const { notes } = plan;
	const noLease = (why: string) => {
		notes.push({
			line,
			text: `${why}, so the tenant is added without a lease.`,
		});
		return null;
	};
	if (rent === 0) return noLease("It has no rent");
	const startCell = get("leaseStart");
	const start = readDay(startCell);
	if (!start) plan.gaps.leaseStart = true;
	const startDate = start ?? gaps.leaseStart;
	if (!startDate) {
		return noLease(
			startCell
				? `The lease start "${startCell}" isn't a date`
				: "It has no lease start date",
		);
	}

	const endCell = get("leaseEnd");
	let endDate = readDay(endCell);
	if (endCell && !endDate && !isMonthToMonth(endCell)) {
		notes.push({
			line,
			text: `The lease end "${endCell}" isn't a date, so the lease is month to month.`,
		});
	}
	if (endDate && endDate < startDate) {
		return noLease("The lease ends before it starts");
	}
	if (endDate && endDate < today) {
		notes.push({
			line,
			text: `The lease ended ${formatDate(endDate)}, so it is set to month to month.`,
		});
		endDate = null;
	}

	const depositCell = get("deposit");
	const deposit = readWholeDollars(depositCell);
	if (depositCell && deposit === null && !isVacant(depositCell)) {
		notes.push({
			line,
			text: `The deposit "${depositCell}" isn't a whole dollar amount, so it is $0.`,
		});
	}
	const dueCell = get("dueDay");
	const due = readDueDay(dueCell);
	if (dueCell && due === null) {
		notes.push({
			line,
			text: `The due day "${dueCell}" isn't a day of the month, so rent is due on the 1st.`,
		});
	}
	return {
		start_date: startDate,
		end_date: endDate,
		rent_amount: rent,
		security_deposit: deposit ?? 0,
		payment_day: due ?? 1,
	};
}
