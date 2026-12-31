/** One cell of a landlord's own spreadsheet, read exactly or not at all. */

import { readAmount, readBankDate } from "#lib/bank-import/bank-cells";
import type { PropertyType } from "#lib/constants/status-types";
import { formatLocalYmd } from "#lib/formatters/date";
import { stateNames } from "#lib/templates/lease-template";

export const oneLine = (cell: string) => cell.trim().replace(/\s+/g, " ");

/** Lower case, letters and digits only: how names and addresses are compared. */
export const matchKey = (text: string | null | undefined) =>
	(text ?? "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

const MONTHS = [
	"jan",
	"feb",
	"mar",
	"apr",
	"may",
	"jun",
	"jul",
	"aug",
	"sep",
	"oct",
	"nov",
	"dec",
];
/** Jan 5, 2024 or January 5 2024. */
const MONTH_FIRST = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/;
/** 5-Jan-24 or 5 January 2024. */
const DAY_FIRST = /^(\d{1,2})[ -]([a-z]{3,9})\.?[ -](\d{4}|\d{2})$/;

/** A calendar date as `YYYY-MM-DD`; null for anything else. */
export function readDay(cell: string): string | null {
	const text = oneLine(cell).toLowerCase();
	const plain = readBankDate(text);
	if (plain) return plain;
	const first = MONTH_FIRST.exec(text);
	const second = DAY_FIRST.exec(text);
	const [name, day, year] = first
		? [first[1], first[2], first[3]]
		: second
			? [second[2], second[1], second[3]]
			: [];
	if (!name || !day || !year) return null;
	const month = MONTHS.indexOf(name.slice(0, 3));
	if (month === -1) return null;
	const date = new Date(
		year.length === 2 ? 2000 + Number(year) : Number(year),
		month,
		Number(day),
	);
	// Feb 30 rolls over to March, so the day is compared.
	return date.getDate() === Number(day) ? formatLocalYmd(date) : null;
}

/** Text that says a lease has no end date, rather than one we can't read. */
export function isMonthToMonth(cell: string): boolean {
	return /^(m2m|mtm|m-t-m|m\/m|monthly|month[ -]to[ -]month|none|n\/?a|-+|open|ongoing)$/i.test(
		oneLine(cell),
	);
}

/** Whole dollars, 0 or more. Rent, deposits and unit rents hold no cents. */
export function readWholeDollars(cell: string): number | null {
	const amount = readAmount(cell.replace(/\s*(\/|per )\s*(mo|month)\.?$/i, ""));
	return amount !== null && amount >= 0 && Number.isInteger(amount)
		? amount
		: null;
}

/** 1 to 31, from "1", "1st" or "the 15th". */
export function readDueDay(cell: string): number | null {
	const match =
		/^(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of (?:the|each) month)?$/i.exec(
			oneLine(cell),
		);
	const day = Number(match?.[1]);
	return day >= 1 && day <= 31 ? day : null;
}

/** Bedrooms and bathrooms; "2/1" and "2bd/1.5ba" in one cell give both. */
export function readRooms(cell: string): {
	bedrooms: number | null;
	bathrooms: number | null;
} | null {
	const text = oneLine(cell).toLowerCase();
	if (/^(studio|efficiency)$/.test(text)) {
		return { bedrooms: 0, bathrooms: null };
	}
	const match =
		/^(\d{1,2}(?:\.\d+)?) ?(?:br|bd|beds?|bedrooms?)?(?: ?[/x,] ?(\d{1,2}(?:\.\d+)?) ?(?:ba|baths?|bathrooms?)?)?$/.exec(
			text,
		);
	if (!match) return null;
	return {
		bedrooms: Number(match[1]),
		bathrooms: match[2] === undefined ? null : Number(match[2]),
	};
}

export function readBathrooms(cell: string): number | null {
	const match = /^(\d{1,2}(?:\.\d+)?) ?(?:ba|baths?|bathrooms?)?$/i.exec(
		oneLine(cell),
	);
	return match ? Number(match[1]) : null;
}

export function readSquareFeet(cell: string): number | null {
	const match = /^(\d{1,3}(?:,\d{3})+|\d+) ?(?:sq\.? ?ft\.?|sf)?$/i.exec(
		oneLine(cell),
	);
	return match ? Number(match[1]?.replace(/,/g, "")) : null;
}

/** "TX", "tx" or "Texas" as "TX". */
export function readState(cell: string): string | null {
	const text = matchKey(cell);
	const code = text.toUpperCase();
	if (Object.hasOwn(stateNames, code)) return code;
	return (
		Object.entries(stateNames).find(
			([, name]) => name.toLowerCase() === text,
		)?.[0] ?? null
	);
}

/** A US ZIP. A spreadsheet drops the leading zero of 02139: it is put back. */
export function readZip(cell: string): string | null {
	const text = oneLine(cell).replace(/\.0$/, "");
	if (/^\d{4}$/.test(text)) return `0${text}`;
	return /^\d{5}(-\d{4})?$/.test(text) ? text : null;
}

export interface Address {
	street: string;
	/** The unit written at the end of the street: "Apt 2" gives "2". */
	unit: string | null;
	city: string | null;
	state: string | null;
	zip: string | null;
}

const UNIT_AT_END =
	/^(.*\d.*?)[,\s]+(?:(?:apt|apartment|unit|suite|ste)\b\.?\s*#?|#)\s*([\w-]{1,10})$/i;

function streetAndUnit(text: string): Pick<Address, "street" | "unit"> {
	const match = UNIT_AT_END.exec(text);
	return match?.[1] && match[2]
		? { street: match[1].replace(/,$/, ""), unit: match[2] }
		: { street: text, unit: null };
}

/**
 * A street alone, or a whole address in one cell: "12 Oak St Apt 2, Austin, TX
 * 78701". What the cell doesn't say is null.
 */
export function readAddress(cell: string): Address {
	const text = oneLine(cell)
		.replace(/,? (?:usa|us|united states)$/i, "")
		.replace(/,$/, "");
	const tail = /^(.*?),?\s+(\d{5}(?:-\d{4})?)$/.exec(text);
	const zip = tail?.[1]?.includes(",") ? (tail[2] ?? null) : null;
	const beforeZip = zip ? (tail?.[1] ?? "") : text;
	const parts = beforeZip.split(",").map((part) => part.trim());
	const last = parts.at(-1) ?? "";

	// "Austin, TX": the state is a part of its own.
	if (parts.length >= 3 && readState(last)) {
		return {
			...streetAndUnit(parts.slice(0, -2).join(", ")),
			city: parts.at(-2) || null,
			state: readState(last),
			zip,
		};
	}
	// "Austin TX": the state ends the city's part.
	const words = last.split(" ");
	for (const size of [1, 2]) {
		const state = readState(words.slice(-size).join(" "));
		if (parts.length >= 2 && words.length > size && state) {
			return {
				...streetAndUnit(parts.slice(0, -1).join(", ")),
				city: words.slice(0, -size).join(" "),
				state,
				zip,
			};
		}
	}
	return { ...streetAndUnit(text), city: null, state: null, zip: null };
}

/** Whether a cell in a name column is really an address: "12 Oak St". */
export const looksLikeAddress = (cell: string) =>
	/^\d+[a-z]?(-\d+)? +\S*\p{L}/iu.test(oneLine(cell));

/** A unit as the owner writes it, without the word in front of it. */
export function readUnit(cell: string): string {
	return oneLine(cell).replace(
		/^(?:(?:unit|apt|apartment)\b\.? *#? *|# *)(?=\S)/i,
		"",
	);
}

export function readPropertyType(cell: string): PropertyType | null {
	const text = matchKey(cell);
	if (/\b(single|sfh|sfr|house|home)\b/.test(text)) return "SINGLE_FAMILY";
	if (/\b(town ?house|townhome|town home)\b/.test(text)) return "TOWNHOUSE";
	if (/\bcond(o|ominium)\b/.test(text)) return "CONDO";
	if (/\b(multi|duplex|triplex|fourplex|quadplex|quad)\b/.test(text))
		return "MULTI_UNIT";
	if (/\b(apartments?|apt)\b/.test(text)) return "APARTMENT";
	if (/\b(commercial|retail|office|warehouse|industrial)\b/.test(text))
		return "COMMERCIAL";
	return text === "other" ? "OTHER" : null;
}

/** What can follow "Vacant" and still be about the unit, not a surname. */
const VACANCY_REST =
	/^(\s*[^\w\s].*|( (\d|now|since|until|till|from|after|as of|for|soon|ready|unit|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec).*))?$/i;

/**
 * A tenant cell that says nobody lives there: "Vacant", "Vacant (painting)",
 * "Available Jan 1". "Vacant Smith" is a person.
 */
export function isVacant(cell: string): boolean {
	const text = oneLine(cell);
	const said =
		/^\(?((currently|now|unit) )?(vacant|empty|available|unoccupied)(?=\W|$)/i.exec(
			text,
		);
	return said
		? VACANCY_REST.test(text.slice(said[0].length))
		: /^\(?(none|n\/?a|tbd|-+)\)?$/i.test(text);
}

/**
 * A name in two parts. "Lee, Jordan" is last name first; "Pat & Sam Lee" keeps
 * both people in the first name, as one tenant.
 */
export function readName(cell: string): {
	first: string;
	last: string | null;
} {
	const text = oneLine(cell);
	const swapped = /^([^\s,&]+), ([^,&]+)$/.exec(text);
	if (swapped?.[1] && swapped[2])
		return { first: swapped[2], last: swapped[1] };
	const space = text.lastIndexOf(" ");
	return space === -1
		? { first: text, last: null }
		: { first: text.slice(0, space), last: text.slice(space + 1) };
}
