/** The U+2212 typographic minus the trend figures use (not hyphen-minus). */
const TYPOGRAPHIC_MINUS = String.fromCharCode(0x2212);

/**
 * `value` rounded to `decimals` places with halves away from zero on both
 * sides: -0.05 rounds to -0.1 as +0.05 rounds to +0.1 (Math.round sends -0.5
 * to -0), so a fall and a rise of one size print alike. Every trend figure
 * (dashboard chips, analytics overview, expenses year over year) rounds here.
 */
export function roundHalfAwayFromZero(value: number, decimals: number): number {
	const scale = 10 ** decimals;
	return (Math.sign(value) * Math.round(Math.abs(value) * scale)) / scale;
}

/**
 * A signed figure to one decimal, as the analytics overview's change lines and
 * the dashboard's occupancy chip print a change: "+1.5", "−25.0", "0.0".
 */
export function formatSignedOneDecimal(value: number): string {
	const rounded = roundHalfAwayFromZero(value, 1);
	const sign = rounded > 0 ? "+" : rounded < 0 ? TYPOGRAPHIC_MINUS : "";
	return `${sign}${Math.abs(rounded).toFixed(1)}`;
}

/**
 * A figure to `fractionDigits` decimals as `toFixed` writes it, with a
 * negative that rounds to zero written unsigned: "-0.0" is "0.0". The report
 * CSVs' number cells (`csvNumber`) are written through it, and a page that
 * shows the same figure prints it through it too, so the page reads what its
 * export holds.
 */
export function formatFixed(value: number, fractionDigits: number): string {
	const text = value.toFixed(fractionDigits);
	return text.startsWith("-") && Number(text) === 0 ? text.slice(1) : text;
}
