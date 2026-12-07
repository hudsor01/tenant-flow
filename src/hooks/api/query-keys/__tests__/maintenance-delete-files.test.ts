/**
 * Deleting a maintenance request removes every file it holds first (66.4-22
 * review cycle 7): its photos, its documents and its expenses' receipts,
 * through the Storage API, while the rows the storage policies key each file
 * on still exist, then their documents rows, then the request. A failed
 * remove stops the delete before any row is gone.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom, mockStorageFrom } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockStorageFrom: vi.fn(),
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: mockFrom,
		storage: { from: mockStorageFrom },
	}),
}));

import { maintenanceMutations } from "../maintenance-keys";

const REQUEST = "00000000-0000-4000-8000-0000000000a1";
const EXPENSE_A = "00000000-0000-4000-8000-0000000000e1";
const EXPENSE_B = "00000000-0000-4000-8000-0000000000e2";

const REQUEST_DOC = {
	id: "00000000-0000-4000-8000-0000000000d1",
	file_path: `maintenance_request/${REQUEST}/1-quote.pdf`,
};
const RECEIPT = {
	id: "00000000-0000-4000-8000-0000000000d2",
	file_path: `expense/${EXPENSE_A}/2-receipt.pdf`,
};
const PHOTO = {
	id: "00000000-0000-4000-8000-0000000000f1",
	storage_path: `${REQUEST}/3-leak.jpg`,
};

/** Each step, in the order it ran. */
let steps: string[];

type Builder = Record<string, ReturnType<typeof vi.fn>>;

/** Each builder `from` returned, with its table and recorded filters. */
let built: { name: string; filters: Record<string, unknown>; chain: Builder }[];

/**
 * A PostgREST builder for `table` that records its filters, answers a read
 * with `rows(filters)` and records a delete as a step.
 */
function table(
	name: string,
	rows: (filters: Record<string, unknown>) => unknown[],
) {
	const filters: Record<string, unknown> = {};
	let deleting = false;
	const chain: Builder = {};
	built.push({ name, filters, chain });
	for (const method of ["select", "gt", "order", "limit"]) {
		chain[method] = vi.fn(() => chain);
	}
	chain.eq = vi.fn((column: string, value: unknown) => {
		filters[column] = value;
		return chain;
	});
	chain.in = vi.fn((column: string, values: unknown) => {
		filters[column] = values;
		return chain;
	});
	chain.delete = vi.fn(() => {
		deleting = true;
		return chain;
	});
	Object.defineProperty(chain, "then", {
		get() {
			if (deleting) steps.push(`delete ${name} ${JSON.stringify(filters)}`);
			const result = Promise.resolve({
				data: deleting ? null : rows(filters),
				error: null,
			});
			return result.then.bind(result);
		},
	});
	return chain;
}

function serve(removeError: unknown = null) {
	mockFrom.mockImplementation((name: string) => {
		switch (name) {
			case "expenses":
				return table(name, () => [{ id: EXPENSE_A }, { id: EXPENSE_B }]);
			case "documents":
				return table(name, (f) =>
					f.entity_type === "maintenance_request" ? [REQUEST_DOC] : [RECEIPT],
				);
			case "maintenance_request_photos":
				return table(name, () => [PHOTO]);
			default:
				return table(name, () => []);
		}
	});
	mockStorageFrom.mockImplementation((bucket: string) => ({
		remove: vi.fn(async (paths: string[]) => {
			steps.push(`remove ${bucket} ${paths.join(",")}`);
			return { data: [], error: removeError };
		}),
	}));
}

function runDelete() {
	const { mutationFn } = maintenanceMutations.delete();
	return mutationFn?.(REQUEST, {} as never);
}

describe("maintenanceMutations.delete removes the request's files first", () => {
	beforeEach(() => {
		steps = [];
		built = [];
		mockFrom.mockReset();
		mockStorageFrom.mockReset();
	});

	it("removes the photos, documents and receipts, then the documents rows, then the request", async () => {
		serve();

		await runDelete();

		expect(steps).toEqual([
			`remove tenant-documents ${REQUEST_DOC.file_path},${RECEIPT.file_path}`,
			`remove maintenance-photos ${PHOTO.storage_path}`,
			`delete documents ${JSON.stringify({ id: [REQUEST_DOC.id, RECEIPT.id] })}`,
			`delete maintenance_requests ${JSON.stringify({ id: REQUEST })}`,
		]);
	});

	it("reads the receipts of every expense of the request, a soft-deleted one included", async () => {
		serve();

		await runDelete();

		const expenseRead = built.find((b) => b.name === "expenses")?.chain;
		expect(expenseRead?.eq).toHaveBeenCalledWith(
			"maintenance_request_id",
			REQUEST,
		);
		expect(expenseRead?.neq).toBeUndefined();
		const receiptRead = built.find(
			(b) => b.name === "documents" && b.filters.entity_type === "expense",
		)?.chain;
		expect(receiptRead?.in).toHaveBeenCalledWith("entity_id", [
			EXPENSE_A,
			EXPENSE_B,
		]);
	});

	it("stops before any row is deleted when a remove fails", async () => {
		const failure = { name: "StorageError", message: "remove failed" };
		serve(failure);

		await expect(runDelete()).rejects.toBe(failure);
		expect(steps.filter((step) => step.startsWith("delete"))).toEqual([]);
	});

	it("skips a path the app never writes, and removes the rest", async () => {
		serve();
		mockFrom.mockImplementation((name: string) =>
			name === "maintenance_request_photos"
				? table(name, () => [PHOTO, { id: "x", storage_path: "../escape.jpg" }])
				: table(name, () => []),
		);

		await runDelete();

		expect(steps).toContain(`remove maintenance-photos ${PHOTO.storage_path}`);
		expect(steps.join("\n")).not.toContain("escape");
	});
});
