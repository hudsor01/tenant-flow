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

const SHORT_CODE = /^[A-Za-z0-9][A-Za-z0-9-]{0,5}$/;

function isUnitIdentifier(unit: string): boolean {
	if (/^#?\d/.test(unit)) return true;
	if (!SHORT_CODE.test(unit)) return false;
	return /\d/.test(unit) || unit === unit.toUpperCase();
}
