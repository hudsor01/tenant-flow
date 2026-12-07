/**
 * Field guards for the typed PostgREST row mappers (CLAUDE.md "RPC /
 * PostgREST return typing"). Each names its mapper in the error, so a
 * dropped `.select(...)` column or a renamed field surfaces as a
 * DiagnosticError at the boundary instead of an "undefined" on screen. The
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
