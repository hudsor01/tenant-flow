/**
 * A unit as a heading or a row names it: "Unit 4B" for a unit number, the
 * name alone for a named unit ("Main House", not "Unit Main House") (QA
 * 2026-11-29 F37). `null` when the unit has no number.
 *
 * A unit number is an identifier: it starts with a digit ("4", "2B", "#12"),
 * or it is a short code of one word, holding a digit ("B2") or written in
 * capitals ("A", "PH-A"). Anything else is a name, and a name stands bare.
 */
export function formatUnitLabel(
	unitNumber: string | null | undefined,
): string | null {
	const unit = unitNumber?.trim();
	if (!unit) return null;
	return isUnitIdentifier(unit) ? `Unit ${unit}` : unit;
}

/**
 * A unit with no number, wherever a picker, a row or a heading names one:
 * the one fallback (dashboard audit 2026-12-12; the app said "Main Unit",
 * "Unnamed unit", "Unit" or nothing, by screen).
 */
const UNNAMED_UNIT_LABEL = "Unnamed unit";

/** `formatUnitLabel`, with `UNNAMED_UNIT_LABEL` for a unit with no number. */
export function formatUnitName(unitNumber: string | null | undefined): string {
	return formatUnitLabel(unitNumber) ?? UNNAMED_UNIT_LABEL;
}

const SHORT_CODE = /^[A-Za-z0-9][A-Za-z0-9-]{0,5}$/;

function isUnitIdentifier(unit: string): boolean {
	if (/^#?\d/.test(unit)) return true;
	if (!SHORT_CODE.test(unit)) return false;
	return /\d/.test(unit) || unit === unit.toUpperCase();
}
