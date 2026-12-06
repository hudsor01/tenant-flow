import { describe, expect, it, vi } from "vitest";
import { type PageRead, readAllPages } from "#lib/read-all-pages";

/** A table of `total` numbered rows, read `pageSize` at a time. */
function table(total: number, pageSize: number, count: number | null = total) {
	let inFlight = 0;
	let maxInFlight = 0;
	const calls: Array<{ from: number; withCount: boolean }> = [];
	const readPage = vi.fn(
		async (from: number, withCount: boolean): Promise<PageRead<number>> => {
			calls.push({ from, withCount });
			inFlight += 1;
			maxInFlight = Math.max(maxInFlight, inFlight);
			// Later pages settle sooner, so order comes from the page index.
			await new Promise((resolve) => setTimeout(resolve, 50 - from / 100));
			inFlight -= 1;
			const rows = Array.from(
				{ length: Math.max(0, Math.min(pageSize, total - from)) },
				(_, i) => from + i,
			);
			return { rows, count: withCount ? count : null };
		},
	);
	return { readPage, calls, maxInFlight: () => maxInFlight };
}

describe("readAllPages (66.4-22 review cycle 3)", () => {
	it("reads one short page once, with the count", async () => {
		const { readPage, calls } = table(7, 10);
		expect(
			await readAllPages(readPage, { pageSize: 10, concurrency: 4 }),
		).toEqual([0, 1, 2, 3, 4, 5, 6]);
		expect(calls).toEqual([{ from: 0, withCount: true }]);
	});

	it("reads every later page from the count, uncounted, in page order", async () => {
		const { readPage, calls } = table(45, 10);
		const rows = await readAllPages(readPage, { pageSize: 10, concurrency: 4 });
		expect(rows).toEqual(Array.from({ length: 45 }, (_, i) => i));
		expect(calls[0]).toEqual({ from: 0, withCount: true });
		expect(
			calls
				.slice(1)
				.map((c) => c.from)
				.sort((a, b) => a - b),
		).toEqual([10, 20, 30, 40]);
		expect(calls.slice(1).every((c) => !c.withCount)).toBe(true);
	});

	it("holds at most `concurrency` pages in flight", async () => {
		const { readPage, maxInFlight } = table(95, 10);
		const rows = await readAllPages(readPage, { pageSize: 10, concurrency: 3 });
		expect(rows).toHaveLength(95);
		expect(maxInFlight()).toBe(3);
	});

	it("reads on past a stale count while the last page is full", async () => {
		// Counted 20, but 25 rows exist by the time the later pages read.
		const { readPage } = table(25, 10, 20);
		expect(
			await readAllPages(readPage, { pageSize: 10, concurrency: 4 }),
		).toEqual(Array.from({ length: 25 }, (_, i) => i));
	});

	it("reads one page at a time when the first page has no count", async () => {
		const { readPage, calls } = table(25, 10, null);
		expect(
			await readAllPages(readPage, { pageSize: 10, concurrency: 4 }),
		).toHaveLength(25);
		expect(calls.map((c) => c.from)).toEqual([0, 10, 20]);
	});

	it("rejects when any page fails", async () => {
		const failure = new Error("canceling statement");
		const readPage = vi.fn(async (from: number) => {
			if (from === 20) throw failure;
			return {
				rows: Array.from({ length: 10 }, (_, i) => from + i),
				count: 40,
			};
		});
		await expect(
			readAllPages(readPage, { pageSize: 10, concurrency: 4 }),
		).rejects.toBe(failure);
	});

	it.each([
		[{ pageSize: 0, concurrency: 4 }],
		[{ pageSize: 10, concurrency: 0 }],
		[{ pageSize: 2.5, concurrency: 4 }],
	])("refuses a malformed bound %j", async (bounds) => {
		const readPage = vi.fn();
		await expect(readAllPages(readPage, bounds)).rejects.toMatchObject({
			name: "RangeError",
		});
		expect(readPage).not.toHaveBeenCalled();
	});
});
