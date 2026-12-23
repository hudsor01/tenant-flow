/** A timestamp in the admin's own time zone, or the fallback when it does not parse. */
export function formatWhen(
	value: string | null,
	options: Intl.DateTimeFormatOptions,
	fallback: string,
): string {
	if (!value) return fallback;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return fallback;
	return date.toLocaleString(undefined, options);
}

export const DAY_AND_TIME: Intl.DateTimeFormatOptions = {
	dateStyle: "medium",
	timeStyle: "short",
};
export const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
