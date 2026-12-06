/**
 * Reads every row of a PostgREST list past its `max_rows` cap, in pages of
 * `pageSize`, with bounded parallelism (66.4-22 review cycle 3: the Expense
 * Report read its pages one at a time).
 *
 * The first page asks for the exact count; the pages after it are known from
 * that count, so they read in parallel, at most `concurrency` at a time, and
 * are joined in page order whatever order they settle in. A last page that is
 * still full (rows added since the count, or a read that returned no count)
 * reads on, one page at a time, until a short page, so no row past the count
 * is dropped. A failed page rejects the whole read: `readPage` throws.
 *
 * `readPage(from, withCount)` reads rows `from` .. `from + pageSize - 1` of a
 * stable order (each list orders on a unique key last, so pages neither
 * overlap nor skip), counting them only when `withCount` is true.
 */

export interface PageRead<T> {
	rows: T[];
	count: number | null;
}

export async function readAllPages<T>(
	readPage: (from: number, withCount: boolean) => Promise<PageRead<T>>,
	{ pageSize, concurrency }: { pageSize: number; concurrency: number },
): Promise<T[]> {
	if (!Number.isInteger(pageSize) || pageSize < 1) {
		throw new RangeError("readAllPages: pageSize must be a positive integer");
	}
	if (!Number.isInteger(concurrency) || concurrency < 1) {
		throw new RangeError(
			"readAllPages: concurrency must be a positive integer",
		);
	}

	const first = await readPage(0, true);
	const pages: T[][] = [first.rows];

	if (first.rows.length === pageSize && first.count !== null) {
		const offsets: number[] = [];
		for (let from = pageSize; from < first.count; from += pageSize) {
			offsets.push(from);
		}
		const later: T[][] = new Array(offsets.length);
		let next = 0;
		const worker = async () => {
			while (next < offsets.length) {
				const index = next++;
				const from = offsets[index];
				if (from === undefined) return;
				later[index] = (await readPage(from, false)).rows;
			}
		};
		await Promise.all(
			Array.from({ length: Math.min(concurrency, offsets.length) }, worker),
		);
		pages.push(...later);
	}

	// Page i always starts at i * pageSize, so the next read starts there.
	let lastLength = pages.at(-1)?.length ?? 0;
	while (lastLength === pageSize) {
		const { rows } = await readPage(pages.length * pageSize, false);
		pages.push(rows);
		lastLength = rows.length;
	}

	return pages.flat();
}
