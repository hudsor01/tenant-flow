const MAX_SEARCH_LENGTH = 100;

/**
 * Normalize user search input for a discrete PostgREST filter param.
 *
 * Value characters are NOT stripped: postgrest-js sends the value in a
 * discrete parameter for `.ilike(col, `%${s}%`)` calls, so dots, `@`, commas
 * and quotes are treated as literal text by PostgREST — stripping them
 * corrupted legitimate email/dotted searches (e.g. "jane.doe@acme.com").
 *
 * Only trims surrounding whitespace and caps length.
 */
export function normalizeSearchInput(input: string): string {
	return input.trim().slice(0, MAX_SEARCH_LENGTH);
}

/**
 * Escape a search value for interpolation into a raw PostgREST `.or()` logic
 * string. Unlike a discrete `.ilike()` param, the `.or()` string is parsed by
 * PostgREST — `, . ( ) :` are structural. To keep the value literal, callers
 * MUST wrap it in double quotes at the call site:
 *
 *   q.or(`name.ilike."%${escapeOrValue(s)}%",city.ilike."%${escapeOrValue(s)}%"`)
 *
 * Inside those double quotes only `\` and `"` are special, so this escapes the
 * backslash FIRST (so an already-escaping backslash isn't double-counted) then
 * the double quote. Value chars like `. , ( ) :` are left intact and become
 * literal text once quote-wrapped.
 */
export function escapeOrValue(input: string): string {
	return normalizeSearchInput(input)
		.replace(/\\/g, "\\\\")
		.replace(/"/g, '\\"');
}

/** Words past this many are ignored, which keeps the request URL short. */
const MAX_SEARCH_WORDS = 8;

/**
 * A raw PostgREST `.or()` string for rows where every word of `input` appears
 * in at least one of `columns`; null for blank input.
 *
 * Matching the whole input against each column cannot find a full name, since
 * first and last names are stored in separate columns.
 */
export function everyWordFilter(
	input: string,
	columns: readonly string[],
): string | null {
	const words = normalizeSearchInput(input)
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, MAX_SEARCH_WORDS)
		.map((word) =>
			columns
				.map((column) => `${column}.ilike."%${escapeOrValue(word)}%"`)
				.join(","),
		);
	if (words.length < 2) return words[0] ?? null;
	return `and(${words.map((word) => `or(${word})`).join(",")})`;
}
