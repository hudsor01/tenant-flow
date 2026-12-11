/**
 * readAllPages (66.4-22 review cycle 4): keyset pages on `id`, one at a time.
 * The table here behaves as PostgREST does for
 * `.gt("id", afterId).order("id").limit(pageSize)` over rows that change
 * between page reads, so the checks hold the guarantee the helper documents:
 * a row that exists for the whole read is returned exactly once, whatever is
 * inserted or deleted between pages. The offset reads it replaced repeated a
 * row when one was inserted before the offset, and skipped one when a row
 * before it was deleted.
 */
import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
	compareUuids,
	type PageRead,
	POSTGREST_MAX_ROWS,
	readAllPages,
	readAllPagesOrEnd,
} from "../_shared/read-all-pages";

interface Row {
	id: string;
}

/** A uuid-shaped id whose text order is `n`'s order. */
function id(n: number): string {
	return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

/**
 * A table of rows, read as PostgREST reads it: ids after the cursor, by id,
 * at most `pageSize`. `between` runs after each page is read, before the
 * next, to model writes that land while the read is in progress.
 */
function table(
	initial: number[],
	between: (pageIndex: number, rows: Map<string, Row>) => void = () => {},
) {
	const rows = new Map<string, Row>(initial.map((n) => [id(n), { id: id(n) }]));
	const cursors: Array<string | null> = [];
	const readPage = vi.fn(async (afterId: string | null, pageSize: number) => {
		cursors.push(afterId);
		const page = [...rows.values()]
			.filter((row) => afterId === null || row.id > afterId)
			.sort((a, b) => (a.id < b.id ? -1 : 1))
			.slice(0, pageSize);
		between(cursors.length - 1, rows);
		return page;
	});
	return { readPage, cursors };
}

const range = (from: number, to: number) =>
	Array.from({ length: to - from }, (_, i) => from + i);

describe("readAllPages", () => {
	it("reads one short page once, from the start", async () => {
		const { readPage, cursors } = table(range(0, 7));
		const rows = await readAllPages((after) => readPage(after, 10), 10);
		expect(rows.map((row) => row.id)).toEqual(range(0, 7).map(id));
		expect(cursors).toEqual([null]);
	});

	it("pages past a full page from the last id read, until a short page", async () => {
		const { readPage, cursors } = table(range(0, 25));
		const rows = await readAllPages((after) => readPage(after, 10), 10);
		expect(rows.map((row) => row.id)).toEqual(range(0, 25).map(id));
		expect(cursors).toEqual([null, id(9), id(19)]);
	});

	it("reads one more, empty, page when the rows fill the last page exactly", async () => {
		const { readPage, cursors } = table(range(0, 20));
		const rows = await readAllPages((after) => readPage(after, 10), 10);
		expect(rows).toHaveLength(20);
		expect(cursors).toEqual([null, id(9), id(19)]);
	});

	it("returns every row that existed throughout once when rows are inserted and deleted between pages", async () => {
		// Ids 0..58 step 2 (30 rows). After page 1, insert ids before the
		// cursor (an offset read would repeat a row) and after it; after page
		// 2, delete rows already read (an offset read would skip one) and one
		// not yet read.
		const initial = range(0, 30).map((n) => n * 2);
		const { readPage } = table(initial, (pageIndex, rows) => {
			if (pageIndex === 0) {
				for (const n of [1, 3, 5, 41, 43]) rows.set(id(n), { id: id(n) });
			}
			if (pageIndex === 1) {
				for (const n of [0, 2, 4, 6, 56]) rows.delete(id(n));
			}
		});
		const rows = await readAllPages((after) => readPage(after, 10), 10);
		const ids = rows.map((row) => row.id);

		expect(new Set(ids).size).toBe(ids.length);
		const throughout = initial.filter((n) => n !== 56).map(id);
		for (const rowId of throughout) expect(ids).toContain(rowId);
		// Inserted after the cursor: read. Inserted before it: not, and no
		// row moved to make room for it.
		expect(ids).toContain(id(41));
		expect(ids).toContain(id(43));
		expect(ids).not.toContain(id(1));
		// Deleted before its page was read: absent.
		expect(ids).not.toContain(id(56));
		expect(ids).toEqual([...ids].sort());
	});

	it("rejects a failed page and reads no page after it", async () => {
		const readPage = vi
			.fn<(after: string | null) => Promise<Row[]>>()
			.mockResolvedValueOnce(range(0, 10).map((n) => ({ id: id(n) })))
			.mockRejectedValueOnce(new Error("page failed"));
		await expect(readAllPages(readPage, 10)).rejects.toMatchObject({
			message: "page failed",
		});
		expect(readPage).toHaveBeenCalledTimes(2);
	});

	it("fails rather than repeat a row a page returns again", async () => {
		const readPage = vi
			.fn<(after: string | null) => Promise<Row[]>>()
			.mockResolvedValueOnce(range(0, 10).map((n) => ({ id: id(n) })))
			.mockResolvedValueOnce(range(9, 19).map((n) => ({ id: id(n) })));
		await expect(readAllPages(readPage, 10)).rejects.toMatchObject({
			message: expect.stringContaining("must ascend past the cursor"),
		});
	});

	it("fails on a page that is not ordered by id, which would skip rows", async () => {
		const readPage = vi.fn(async () => [{ id: id(2) }, { id: id(1) }]);
		await expect(readAllPages(readPage, 10)).rejects.toMatchObject({
			message: expect.stringContaining("must ascend past the cursor"),
		});
	});

	it("fails on a page longer than the page size", async () => {
		const readPage = vi.fn(async () => range(0, 3).map((n) => ({ id: id(n) })));
		await expect(readAllPages(readPage, 2)).rejects.toMatchObject({
			message: "readAllPages: a page returned 3 rows, more than 2",
		});
	});

	it("pages by max_rows by default and refuses a page size max_rows would cut", async () => {
		const { readPage, cursors } = table(range(0, 3));
		await readAllPages((after) => readPage(after, POSTGREST_MAX_ROWS));
		expect(cursors).toEqual([null]);
		for (const pageSize of [0, 1.5, POSTGREST_MAX_ROWS + 1]) {
			await expect(
				readAllPages(async () => [], pageSize),
			).rejects.toBeInstanceOf(RangeError);
		}
	});
});

// 66.4-22 review cycle 5: a reader that gets a PostgREST `{ error }` (or a
// payload its caller refuses) ends the read with it, instead of throwing a
// private class and catching it back.
describe("readAllPagesOrEnd", () => {
	it("returns every row when no page ends the read", async () => {
		const { readPage, cursors } = table(range(0, 25));
		const read = await readAllPagesOrEnd<Row, string>(
			async (after) => ({ rows: await readPage(after, 10) }),
			10,
		);
		expect(read).toEqual({
			ended: false,
			rows: range(0, 25).map((n) => ({ id: id(n) })),
		});
		expect(cursors).toEqual([null, id(9), id(19)]);
	});

	it("ends with a page's value and reads no page after it", async () => {
		const error = { code: "57014", message: "canceling statement" };
		const readPage = vi
			.fn<(after: string | null) => Promise<PageRead<Row, typeof error>>>()
			.mockResolvedValueOnce({
				rows: range(0, 10).map((n) => ({ id: id(n) })),
			})
			.mockResolvedValueOnce({ end: error })
			.mockResolvedValueOnce({ rows: [] });
		const read = await readAllPagesOrEnd(readPage, 10);
		expect(read).toEqual({ ended: true, end: error });
		expect(readPage).toHaveBeenCalledTimes(2);
	});

	it("ends on the first page with no row read", async () => {
		const readPage = vi.fn(async (): Promise<PageRead<Row, string>> => ({
			end: "refused",
		}));
		expect(await readAllPagesOrEnd(readPage, 10)).toEqual({
			ended: true,
			end: "refused",
		});
		expect(readPage).toHaveBeenCalledTimes(1);
	});

	it("keeps readAllPages' refusals: an out-of-order page and a bad page size", async () => {
		await expect(
			readAllPagesOrEnd<Row, never>(async () => ({
				rows: [{ id: id(2) }, { id: id(1) }],
			})),
		).rejects.toMatchObject({
			message: expect.stringContaining("must ascend past the cursor"),
		});
		await expect(
			readAllPagesOrEnd<Row, never>(async () => ({ rows: [] }), 0),
		).rejects.toBeInstanceOf(RangeError);
	});
});

// 66.4-22 review cycle 5: one uuid comparator, Postgres's byte order, for
// every client sort that ties on an id.
describe("compareUuids", () => {
	it("orders uuids as Postgres does: by their text's code units", () => {
		const ids = [id(10), id(2), id(255), id(2)];
		expect([...ids].sort(compareUuids)).toEqual([
			id(2),
			id(2),
			id(10),
			id(255),
		]);
		expect(compareUuids(id(1), id(1))).toBe(0);
		expect(compareUuids(id(1), id(2))).toBe(-1);
		expect(compareUuids(id(2), id(1))).toBe(1);
		// Where a locale order differs, the bytes win.
		expect(compareUuids("A1", "a0")).toBe(-1);
		expect("A1".localeCompare("a0")).toBeGreaterThan(0);
	});

	it("is the only id order in src/hooks/api: no localeCompare on an id", () => {
		const files = (dir: string): string[] =>
			readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
				const path = join(dir, entry.name);
				if (entry.isDirectory()) return files(path);
				return /\.tsx?$/.test(entry.name) ? [path] : [];
			});
		const offenders = files(join(process.cwd(), "src/hooks/api")).filter(
			(file) =>
				/\b(?:id|[a-z]+_id)\.localeCompare\(/.test(
					readFileSync(file, "utf8"),
				),
		);
		expect(offenders.map((file) => relative(process.cwd(), file))).toEqual(
			[],
		);
	});
});
