export const getInitials = (name: string): string => {
	return name
		.split(" ")
		.map((n) => n[0])
		.join("")
		.toUpperCase()
		.slice(0, 2);
};

/**
 * The parts that are present (not null, undefined or empty), joined with
 * `separator`: a location ("Maple Court, Unit 4B") or a row's second line
 * ("Nov 15 · ABC Plumbing") with no stray separator for a missing part.
 */
export function joinPresent(
	parts: ReadonlyArray<string | null | undefined>,
	separator: string,
): string {
	return parts.filter((part): part is string => Boolean(part)).join(separator);
}
