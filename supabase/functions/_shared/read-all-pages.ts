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
 *
 * ENDING EARLY. A reader that gets an error it returns rather than throws
 * (a PostgREST `{ error }`), or a payload its caller refuses, pages through
 * `readAllPagesOrEnd`: its `readPage` returns `{ rows }` to go on or
 * `{ end }` to stop, and the read resolves to `{ ended: true, end }` with no
 * page read after it, so no caller throws and catches its own value to carry
 * it out. `readAllPages` is that read with no early end.
 */

/**
 * Two uuids in Postgres's order for them: byte by byte, which for the
 * lower-case hex-and-hyphen text PostgREST returns is the order of its UTF-16
 * code units, so they compare as plain strings. Never `localeCompare`, which
 * may weigh the hyphens or the letters differently from Postgres. Every
 * client sort that ties on an id (the expense lists, the recurring rules, the
 * units, the property performance rows) breaks the tie with it, the order the
 * keyset cursor above walks.
 */
export function compareUuids(a: string, b: string): number {
	return a === b ? 0 : a < b ? -1 : 1;
}

/** PostgREST's `max_rows`: one read returns at most this many rows. */
export const POSTGREST_MAX_ROWS = 1000;

/** One page of `readAllPagesOrEnd`: its rows, or the value that ends the read. */
export type PageRead<T, E> = { readonly rows: readonly T[] } | { readonly end: E };

/** A `readAllPagesOrEnd` read: every row, or the value a page ended it with. */
export type PagedRead<T, E> =
	| { readonly ended: false; readonly rows: T[] }
	| { readonly ended: true; readonly end: E };

export async function readAllPagesOrEnd<T extends { readonly id: string }, E>(
	readPage: (afterId: string | null) => PromiseLike<PageRead<T, E>>,
	pageSize: number = POSTGREST_MAX_ROWS,
): Promise<PagedRead<T, E>> {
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
		if (!("rows" in page)) return { ended: true, end: page.end };
		if (page.rows.length > pageSize) {
			throw new Error(
				`readAllPages: a page returned ${page.rows.length} rows, more than ${pageSize}`,
			);
		}
		for (const row of page.rows) {
			if (cursor !== null && !(row.id > cursor)) {
				throw new Error(
					"readAllPages: a page's ids must ascend past the cursor (order by id, read ids after it)",
				);
			}
			rows.push(row);
			cursor = row.id;
		}
		if (page.rows.length < pageSize) return { ended: false, rows };
	}
}

export async function readAllPages<T extends { readonly id: string }>(
	readPage: (afterId: string | null) => PromiseLike<readonly T[]>,
	pageSize: number = POSTGREST_MAX_ROWS,
): Promise<T[]> {
	const read = await readAllPagesOrEnd<T, never>(
		async (afterId) => ({ rows: await readPage(afterId) }),
		pageSize,
	);
	return read.ended ? read.end : read.rows;
}
