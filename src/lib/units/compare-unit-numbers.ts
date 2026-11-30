/**
 * Orders unit numbers as people count them (QA 2026-11-29 F23): "2" before
 * "10", "101" before "102" before "PH-A", case aside. The unit lists came
 * back in creation order ("PH-A, 102, 101"), and PostgREST's
 * `order=unit_number` sorts text, which puts "10" before "9". A unit with no
 * number sorts first.
 */
export function compareUnitNumbers(
	a: string | null | undefined,
	b: string | null | undefined,
): number {
	return (a ?? "").localeCompare(b ?? "", undefined, {
		numeric: true,
		sensitivity: "base",
	});
}
