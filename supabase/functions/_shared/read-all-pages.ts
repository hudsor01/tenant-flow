/**
 * Reads every row of a PostgREST list past its `max_rows` cap, a keyset page
 * at a time on `id` (66.4-22 review cycle 4). The one paging helper: the
 * browser's "every row" reads (the Expense Report, the recurring rules, the
 * property pickers, a request's Expenses card) and the GDPR export
 * (`export-user-data`) all page through it. Import-free and Deno-free, so
 * both runtimes load it.
 *
 * WHY KEYSET ON ID, ONE PAGE AT A TIME. An offset page is a position in an
 * order, and a write between two page reads moves every later position: an
 * insert or a delete before the offset repeats or skips a row at the page
 * boundary, and an edit that changes a sort column (an expense's date)
 * moves the row across pages. Reading the offsets in parallel only widens
 * that window. A keyset page is "the next `pageSize` ids after the last one
 * read", and an id is unique and never changes, so:
 *   - a row that exists for the whole read is read exactly once, whatever
 *     is inserted, deleted or edited meanwhile;
 *   - a row inserted during the read is included when its id falls after
 *     the cursor, and a row deleted during it is absent once deleted; neither
 *     shifts another row.
 * Each page needs the previous page's last id, so the pages read in turn;
 * the caller sorts the rows into the order it shows (by date, by name).
 *
 * CONTRACT. `readPage(afterId)` returns at most `pageSize` rows with
 * `id > afterId` (every row when `afterId` is null), ordered by id ascending:
 * `.gt("id", afterId).order("id", { ascending: true }).limit(pageSize)`.
 * Ids are uuids, which Postgres orders byte by byte, the order of their
 * lower-case text, so the cursor compares as a string. A page shorter than
 * `pageSize` is the last. A page whose ids do not ascend past the cursor (a
 * reader without the order, or a row read twice) fails the read rather than
 * skipping or repeating a row: no row is ever returned twice. A failed page
 * rejects the read (`readPage` throws), and no page reads after it.
 */

/** PostgREST's `max_rows`: one read returns at most this many rows. */
export const POSTGREST_MAX_ROWS = 1000;

export async function readAllPages<T extends { readonly id: string }>(
	readPage: (afterId: string | null) => PromiseLike<readonly T[]>,
	pageSize: number = POSTGREST_MAX_ROWS,
): Promise<T[]> {
	// A page larger than max_rows comes back cut at max_rows, which reads as
	// a short (last) page and would end the read early.
	if (
		!Number.isInteger(pageSize) ||
		pageSize < 1 ||
		pageSize > POSTGREST_MAX_ROWS
	) {
		throw new RangeError(
			`readAllPages: pageSize must be an integer from 1 to ${POSTGREST_MAX_ROWS}`,
		);
	}

	const rows: T[] = [];
	let cursor: string | null = null;
	for (;;) {
		const page = await readPage(cursor);
		if (page.length > pageSize) {
			throw new Error(
				`readAllPages: a page returned ${page.length} rows, more than ${pageSize}`,
			);
		}
		for (const row of page) {
			if (cursor !== null && !(row.id > cursor)) {
				throw new Error(
					"readAllPages: a page's ids must ascend past the cursor (order by id, read ids after it)",
				);
			}
			rows.push(row);
			cursor = row.id;
		}
		if (page.length < pageSize) return rows;
	}
}
