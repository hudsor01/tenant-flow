/**
 * Reads a landlord's own spreadsheet, CSV or Excel, into a table (IMPORT-01).
 * Nothing leaves the browser here.
 *
 * People put a title above their table, keep other sheets beside it and leave
 * blank rows, so the header is the row that names the most columns we know,
 * on whichever sheet names the most.
 */

import Papa from "papaparse";
import { formatCount } from "#lib/formatters/count";
import { oneLine } from "./cells";
import { type ColumnMap, guessColumns } from "./columns";

/**
 * One import is one database statement with an 8-second limit. Uploading a
 * second file, or the same one again, adds only what is new.
 */
const SHEET_MAX_ROWS = 250;
/** How far down a header is looked for. */
const HEADER_SEARCH_ROWS = 20;

export interface SheetLine {
	/** Its row in the file, as a spreadsheet numbers it. */
	line: number;
	cells: string[];
}

export interface SheetTable {
	/** Each column's name, or "Column 3" where the file has none. */
	columns: string[];
	lines: SheetLine[];
	/** The columns recognized by name. */
	guess: ColumnMap;
	/** The sheet's name, when the file has several. */
	sheet: string | null;
}

type SheetResult =
	| { ok: true; table: SheetTable }
	| { ok: false; message: string };

const refuse = (message: string) => ({ ok: false, message }) as const;

const isBlank = (line: SheetLine) => line.cells.every((cell) => !cell.trim());

interface Candidate {
	table: SheetTable;
	/** How many columns the header names. */
	known: number;
}

function tableFrom(lines: SheetLine[], sheet: string | null): Candidate | null {
	const filled = lines.filter((line) => !isBlank(line));
	let header = -1;
	let guess: ColumnMap = {};
	filled.slice(0, HEADER_SEARCH_ROWS).forEach(({ cells }, index) => {
		const found = guessColumns(cells);
		if (Object.keys(found).length > Object.keys(guess).length) {
			header = index;
			guess = found;
		}
	});
	const known = Object.keys(guess).length;
	// One known word is as likely a title as a header.
	if (known < 2) {
		header = 0;
		guess = {};
	}
	const names = filled[header]?.cells ?? [];
	const rows = filled.slice(header + 1);
	if (rows.length === 0) return null;
	const width = Math.max(names.length, ...rows.map((row) => row.cells.length));
	return {
		known,
		table: {
			columns: Array.from(
				{ length: width },
				(_, index) => oneLine(names[index] ?? "") || `Column ${index + 1}`,
			),
			lines: rows,
			guess,
			sheet,
		},
	};
}

function finish(candidates: (Candidate | null)[]): SheetResult {
	const best = candidates
		.filter((candidate) => candidate !== null)
		.sort((a, b) => b.known - a.known)[0];
	if (!best) {
		return refuse(
			"The file has no rows to import. It needs a row of column names with your units below it.",
		);
	}
	if (best.table.lines.length > SHEET_MAX_ROWS) {
		return refuse(
			`The file has more than ${formatCount(SHEET_MAX_ROWS, "row")}. Split it and import one part at a time.`,
		);
	}
	return {
		ok: true,
		table: {
			...best.table,
			sheet: candidates.length > 1 ? best.table.sheet : null,
		},
	};
}

function readCsvText(text: string): SheetResult {
	const { data, errors } = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
		delimitersToGuess: [",", "\t", ";"],
	});
	if (errors.some((error) => error.type === "Quotes")) {
		return refuse("The file is damaged or incomplete. Save it again.");
	}
	return finish([
		tableFrom(
			data.map((cells, index) => ({ line: index + 1, cells })),
			null,
		),
	]);
}

async function readWorkbook(bytes: ArrayBuffer): Promise<SheetResult> {
	const XLSX = await import("xlsx");
	let book: import("xlsx").WorkBook;
	try {
		book = XLSX.read(bytes, { cellNF: true, dense: false });
	} catch {
		return refuse(
			"The file can't be opened. If it has a password, remove it, or save the sheet as CSV.",
		);
	}
	const text = (cell: import("xlsx").CellObject | undefined): string => {
		if (!cell || cell.v === undefined || cell.t === "e") return "";
		if (cell.t !== "n") return String(cell.v);
		if (cell.z && XLSX.SSF.is_date(String(cell.z))) {
			const { y, m, d } = XLSX.SSF.parse_date_code(Number(cell.v));
			return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
		}
		// A number as stored, not as shown: $1,250 can be 1250.5 underneath. A
		// format that adds leading zeros is a ZIP.
		return cell.w && /^0\d+$/.test(cell.w) ? cell.w : String(cell.v);
	};
	return finish(
		book.SheetNames.map((name) => {
			const sheet = book.Sheets[name];
			const ref = sheet?.["!ref"];
			if (!sheet || !ref) return null;
			const { s, e } = XLSX.utils.decode_range(ref);
			// A formatted but empty sheet can claim a million rows.
			const lastRow = Math.min(e.r, s.r + SHEET_MAX_ROWS * 4);
			const lastColumn = Math.min(e.c, s.c + 99);
			const lines: SheetLine[] = [];
			for (let r = s.r; r <= lastRow; r += 1) {
				const cells: string[] = [];
				for (let c = s.c; c <= lastColumn; c += 1) {
					cells.push(text(sheet[XLSX.utils.encode_cell({ r, c })]));
				}
				lines.push({ line: r + 1, cells });
			}
			return tableFrom(lines, name);
		}),
	);
}

/** Reads the file the owner chose. */
export async function readSheetFile(file: File): Promise<SheetResult> {
	return /\.(xlsx|xls)$/i.test(file.name)
		? readWorkbook(await file.arrayBuffer())
		: readCsvText(await file.text());
}
