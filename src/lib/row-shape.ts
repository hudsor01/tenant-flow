/**
 * Field guards for the typed PostgREST row mappers (CLAUDE.md "RPC /
 * PostgREST return typing"). Each names its mapper in the error, so a
 * NOT NULL column dropped from a `.select(...)`, or a field of the wrong
 * type, surfaces as a DiagnosticError at the boundary instead of an
 * "undefined" on screen. The nullable guards read an absent field as null
 * (66.4-22 review cycle 29: this said every dropped column surfaces): some
 * mappers read selects that leave a nullable column out
 * (`mapRentalApplicationRow`). Where a nullable column carries meaning,
 * pin the select's column list in a test, as `EXPENSE_SELECT` is. The
 * RPC `Json` counterparts are in `#lib/rpc-shape`.
 */

import { DiagnosticError } from "#lib/diagnostic-error";

/** A PostgREST row before mapping. */
export type PostgrestRow = Record<string, unknown>;

/** A row object, copied; anything else (null, an array, a scalar) throws. */
export function asRow(mapper: string, raw: unknown): PostgrestRow {
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
		throw new DiagnosticError(
			`${mapper}: expected a row object from the PostgREST response`,
		);
	}
	return { ...raw };
}

/** A NOT NULL text column: a string, or it throws. */
export function requireString(
	mapper: string,
	row: PostgrestRow,
	field: string,
): string {
	const value = row[field];
	if (typeof value !== "string") {
		throw new DiagnosticError(
			`${mapper}: NOT NULL field '${field}' missing or non-string from PostgREST response`,
		);
	}
	return value;
}

/** A nullable text column: null when absent, a string, or it throws. */
export function nullableString(
	mapper: string,
	row: PostgrestRow,
	field: string,
): string | null {
	const value = row[field];
	if (value === null || value === undefined) return null;
	if (typeof value !== "string") {
		throw new DiagnosticError(
			`${mapper}: '${field}' is not a string in the PostgREST response`,
		);
	}
	return value;
}

/**
 * A text column read leniently: the string, or null for anything else. It
 * never throws, so a wrong-typed value reads as empty: use it only where a
 * mapper chose that over failing, and `nullableString` everywhere else.
 */
export function stringOrNull(row: PostgrestRow, field: string): string | null {
	const value = row[field];
	return typeof value === "string" ? value : null;
}

/** A NOT NULL number column: a finite number, or it throws. */
export function requireNumber(
	mapper: string,
	row: PostgrestRow,
	field: string,
): number {
	const value = row[field];
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new DiagnosticError(
			`${mapper}: NOT NULL field '${field}' missing or not a finite number from PostgREST response`,
		);
	}
	return value;
}

/** A nullable number column: null when absent, a finite number, or it throws. */
export function nullableNumber(
	mapper: string,
	row: PostgrestRow,
	field: string,
): number | null {
	const value = row[field];
	if (value === null || value === undefined) return null;
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new DiagnosticError(
			`${mapper}: '${field}' is not a finite number in the PostgREST response`,
		);
	}
	return value;
}

/**
 * A nullable `numeric` column, which PostgREST hands back as a JSON string on
 * some paths: null when absent, a finite number or a non-blank string that
 * parses to one, or it throws. A non-numeric value in a numeric column is
 * corruption, not an empty field.
 */
export function nullableNumeric(
	mapper: string,
	row: PostgrestRow,
	field: string,
): number | null {
	const value = row[field];
	if (value === null || value === undefined) return null;
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	throw new DiagnosticError(
		`${mapper}: numeric field '${field}' is neither a number nor a numeric string in the PostgREST response`,
	);
}

/** A NOT NULL `numeric` column: what `nullableNumeric` reads, never null. */
export function requireNumeric(
	mapper: string,
	row: PostgrestRow,
	field: string,
): number {
	const value = nullableNumeric(mapper, row, field);
	if (value === null) {
		throw new DiagnosticError(
			`${mapper}: NOT NULL field '${field}' missing from PostgREST response`,
		);
	}
	return value;
}

/** A NOT NULL boolean column: a boolean, or it throws. */
export function requireBoolean(
	mapper: string,
	row: PostgrestRow,
	field: string,
): boolean {
	const value = row[field];
	if (typeof value !== "boolean") {
		throw new DiagnosticError(
			`${mapper}: NOT NULL field '${field}' missing or non-boolean from PostgREST response`,
		);
	}
	return value;
}

/**
 * A to-one PostgREST embed (a many-to-one join, which PostgREST returns as an
 * object): its row, or null when no parent row is visible (absent, or hidden
 * by RLS). The key itself must be there: an absent one means the select
 * dropped the embed, and every row would show without its names, so it
 * throws, as does any other shape (an array is a to-many embed).
 */
export function toOneEmbed(
	mapper: string,
	row: PostgrestRow,
	key: string,
): PostgrestRow | null {
	if (!(key in row)) {
		throw new DiagnosticError(
			`${mapper}: embed '${key}' missing from PostgREST response`,
		);
	}
	const value = row[key];
	if (value === null) return null;
	if (typeof value !== "object" || Array.isArray(value)) {
		throw new DiagnosticError(
			`${mapper}: embed '${key}' is not a single row in the PostgREST response`,
		);
	}
	return { ...value };
}
