/**
 * Recurring expense rules (66.4 D-12, C-8, UI-13): the paged, sorted rule
 * list through its typed mapper, the create RPC with the owner's day, the
 * edit limited to the granted columns, the stop, and the cap-error predicate.
 */

import {
	MutationObserver,
	type MutationObserverOptions,
	QueryClient,
} from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom, mockRpc, mockHandlePostgrestError } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockRpc: vi.fn(),
	mockHandlePostgrestError: vi.fn((error: unknown) => {
		throw error;
	}),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom, rpc: mockRpc }),
}));

vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: mockHandlePostgrestError,
}));

import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expenseKeys } from "../query-keys/expense-keys";
import {
	type ExpenseRecurrenceRow,
	expenseRecurrenceMutations,
	expenseRecurrenceQueries,
	isRecurrenceCapError,
	isRecurrenceLastDateError,
	recurrenceLastDateRefusal,
	recurrenceStatus,
} from "../query-keys/expense-recurrence-keys";

const PROPERTY = "00000000-0000-4000-8000-0000000000c1";
const UNIT = "00000000-0000-4000-8000-0000000000d1";
const RULE = "00000000-0000-4000-8000-0000000000f1";

/** A raw rule row as PostgREST returns it. */
function rawRule(overrides: Record<string, unknown> = {}) {
	return {
		id: RULE,
		property_id: PROPERTY,
		unit_id: null,
		category: "mortgage_interest",
		vendor_name: "First Bank",
		amount: 1450,
		description: null,
		frequency: "monthly",
		start_date: "2026-01-31",
		end_date: null,
		next_due_date: "2026-12-31",
		active: true,
		created_at: "2026-11-01T00:00:00+00:00",
		updated_at: "2026-11-01T00:00:00+00:00",
		properties: { name: "Maple Court", status: "active" },
		units: null,
		...overrides,
	};
}

/** The form's values for a monthly mortgage payment on the whole property. */
const FORM = {
	property_id: PROPERTY,
	unit_id: null,
	category: "mortgage_interest",
	amount: "1450.00",
	expense_date: "2026-01-31",
	vendor_name: "  First Bank ",
	description: "",
	frequency: "monthly" as const,
	end_date: "",
};

function client() {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/** Runs a mutation factory's options once, as useMutation would. */
function run<TData, TVariables>(
	options: MutationObserverOptions<TData, Error, TVariables>,
	variables: NoInfer<TVariables>,
): Promise<TData> {
	return new MutationObserver(client(), options).mutate(variables);
}

beforeEach(() => {
	mockFrom.mockReset();
	mockRpc.mockReset();
	mockHandlePostgrestError.mockClear();
});

describe("expenseRecurrenceQueries.list", () => {
	it("keys under the expenses root, so every expense write refreshes it", () => {
		expect(expenseRecurrenceQueries.list().queryKey).toEqual(
			expenseKeys.recurrences(),
		);
		expect(expenseKeys.recurrences()).toEqual(["expenses", "recurrences"]);
	});

	it("selects the rule columns with the property and unit embeds, in keyset pages on id", async () => {
		const chain = createQueryChain({ data: [rawRule()], error: null });
		mockFrom.mockReturnValue(chain);

		const rows = await client().query(expenseRecurrenceQueries.list());

		expect(mockFrom).toHaveBeenCalledWith("expense_recurrences");
		expect(chain.select).toHaveBeenCalledWith(
			"id, property_id, unit_id, category, vendor_name, amount, description, frequency, start_date, end_date, next_due_date, active, created_at, updated_at, properties(name, status), units(unit_number)",
		);
		expect(chain.order).toHaveBeenCalledExactlyOnceWith("id", {
			ascending: true,
		});
		expect(chain.limit).toHaveBeenCalledExactlyOnceWith(1000);
		expect(chain.gt).not.toHaveBeenCalled();
		expect(chain.range).not.toHaveBeenCalled();
		const expected: ExpenseRecurrenceRow = {
			id: RULE,
			property_id: PROPERTY,
			unit_id: null,
			category: "mortgage_interest",
			vendor_name: "First Bank",
			amount: 1450,
			description: null,
			frequency: "monthly",
			start_date: "2026-01-31",
			end_date: null,
			next_due_date: "2026-12-31",
			active: true,
			created_at: "2026-11-01T00:00:00+00:00",
			updated_at: "2026-11-01T00:00:00+00:00",
			property_name: "Maple Court",
			property_status: "active",
			unit_number: null,
		};
		expect(rows).toEqual([expected]);
	});

	it("lists live rules by next date, then stopped or ended ones by latest change (UI-13)", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				// In id order, as the keyset pages read them; the list's order is
				// the client's.
				data: [
					// Active, but its property is soft-deleted: not live.
					rawRule({
						id: "deleted-property",
						next_due_date: "2026-12-01",
						updated_at: "2026-10-15T00:00:00+00:00",
						properties: { name: "Old Duplex", status: "inactive" },
					}),
					rawRule({
						id: "ended",
						end_date: "2026-06-30",
						next_due_date: "2026-07-31",
						updated_at: "2026-11-20T00:00:00+00:00",
					}),
					rawRule({ id: "live-late", next_due_date: "2027-01-15" }),
					rawRule({
						id: "live-on-last-day",
						end_date: "2026-12-10",
						next_due_date: "2026-12-10",
					}),
					rawRule({
						id: "live-soon",
						next_due_date: "2026-12-05",
						unit_id: UNIT,
						units: [{ unit_number: "2B" }],
					}),
					rawRule({
						id: "stopped-old",
						active: false,
						updated_at: "2026-10-01T00:00:00+00:00",
					}),
				],
				error: null,
			}),
		);

		const rows = await client().query(expenseRecurrenceQueries.list());

		expect(rows.map((r) => r.id)).toEqual([
			"live-soon",
			"live-on-last-day",
			"live-late",
			"ended",
			"deleted-property",
			"stopped-old",
		]);
		expect(rows[0]?.unit_number).toBe("2B");
	});

	// 66.4-22 review cycle 5: a tie breaks by id in Postgres's byte order
	// (compareUuids), the order the expense lists use, never localeCompare,
	// which puts "a0" before "A1" where the bytes put "A1" first.
	it("breaks a tie by id in byte order, as the expense lists do", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [
					rawRule({ id: "A1", next_due_date: "2026-12-05" }),
					rawRule({ id: "a0", next_due_date: "2026-12-05" }),
				],
				error: null,
			}),
		);

		const rows = await client().query(expenseRecurrenceQueries.list());

		expect(rows.map((r) => r.id)).toEqual(["A1", "a0"]);
		expect("a0".localeCompare("A1")).toBeLessThan(0);
	});

	// 66.4-22 review cycle 2, finding 8: the list's order is the client's, so a
	// server cut by another order dropped the wrong rules. Every page is read
	// and the full set sorted: the newest change, on the second page, leads
	// the stopped rules.
	it("reads every page before it sorts, so no rule is cut by another order", async () => {
		const firstPage = Array.from({ length: 1000 }, (_, i) =>
			rawRule({
				id: `stopped-${String(i).padStart(4, "0")}`,
				active: false,
				updated_at: "2026-01-01T00:00:00+00:00",
			}),
		);
		const first = createQueryChain({ data: firstPage, error: null });
		const second = createQueryChain({
			data: [
				rawRule({
					id: "stopped-newest",
					active: false,
					updated_at: "2026-11-30T00:00:00+00:00",
				}),
				rawRule({ id: "u-live", next_due_date: "2026-12-31" }),
			],
			error: null,
		});
		mockFrom.mockReturnValueOnce(first).mockReturnValueOnce(second);

		const rows = await client().query(expenseRecurrenceQueries.list());

		expect(first.gt).not.toHaveBeenCalled();
		expect(second.gt).toHaveBeenCalledWith("id", "stopped-0999");
		expect(mockFrom).toHaveBeenCalledTimes(2);
		expect(rows).toHaveLength(1002);
		expect(rows.slice(0, 3).map((r) => r.id)).toEqual([
			"u-live",
			"stopped-newest",
			"stopped-0000",
		]);
	});

	it.each([
		["frequency", { frequency: "weekly" }, "invalid frequency 'weekly'"],
		["category", { category: "Mortgage" }, "invalid category 'Mortgage'"],
		["active", { active: null }, "'active'"],
		["next_due_date", { next_due_date: null }, "'next_due_date'"],
	])("rejects a row with a bad %s", async (_field, override, message) => {
		mockFrom.mockReturnValue(
			createQueryChain({ data: [rawRule(override)], error: null }),
		);
		await expect(
			client().query(expenseRecurrenceQueries.list()),
		).rejects.toMatchObject({
			name: "DiagnosticError",
			message: expect.stringContaining(`mapExpenseRecurrenceRow: `),
		});
		await expect(
			client().query(expenseRecurrenceQueries.list()),
		).rejects.toMatchObject({ message: expect.stringContaining(message) });
	});
});

describe("expenseRecurrenceMutations.create", () => {
	it("sends every argument by name, with the owner's day, and returns the rule id", async () => {
		mockRpc.mockResolvedValue({ data: RULE, error: null });

		const id = await run(expenseRecurrenceMutations.create(), {
			...FORM,
			unit_id: UNIT,
			end_date: "2027-12-31",
			description: " Loan 1234 ",
			today: "2026-12-04",
		});

		expect(id).toBe(RULE);
		expect(mockRpc).toHaveBeenCalledWith("create_expense_recurrence", {
			p_property_id: PROPERTY,
			p_unit_id: UNIT,
			p_category: "mortgage_interest",
			p_vendor_name: "First Bank",
			p_amount: 1450,
			p_description: "Loan 1234",
			p_frequency: "monthly",
			p_start_date: "2026-01-31",
			p_end_date: "2027-12-31",
			p_today: "2026-12-04",
		});
	});

	it("sends no unit, payee, description or last date as null", async () => {
		mockRpc.mockResolvedValue({ data: RULE, error: null });

		await run(expenseRecurrenceMutations.create(), {
			...FORM,
			vendor_name: "",
			today: "2026-12-04",
		});

		expect(mockRpc.mock.calls[0]?.[1]).toMatchObject({
			p_unit_id: null,
			p_vendor_name: null,
			p_description: null,
			p_end_date: null,
		});
	});

	it("refuses a first date past the 12-month cap before calling the server", async () => {
		await expect(
			run(expenseRecurrenceMutations.create(), {
				...FORM,
				expense_date: "2025-12-03",
				today: "2026-12-04",
			}),
		).rejects.toMatchObject({
			message: expect.stringContaining(
				"The first date can be at most 12 months ago.",
			),
		});
		expect(mockRpc).not.toHaveBeenCalled();
	});

	it("refuses a malformed owner day", async () => {
		await expect(
			run(expenseRecurrenceMutations.create(), {
				...FORM,
				today: "12/04/2026",
			}),
		).rejects.toMatchObject({ name: "DiagnosticError" });
		expect(mockRpc).not.toHaveBeenCalled();
	});

	it("passes the server's refusal to handlePostgrestError", async () => {
		const error = {
			code: "22023",
			message: "The first date can be at most 12 months ago.",
			details: null,
			hint: null,
		};
		mockRpc.mockResolvedValue({ data: null, error });

		await expect(
			run(expenseRecurrenceMutations.create(), {
				...FORM,
				today: "2026-12-04",
			}),
		).rejects.toBe(error);
		// Expected, not reported: the form shows it on its date field.
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(
			error,
			"recurring expenses",
			{ expected: isRecurrenceCapError },
		);
	});

	it("rejects a response without the rule id", async () => {
		mockRpc.mockResolvedValue({ data: null, error: null });
		await expect(
			run(expenseRecurrenceMutations.create(), {
				...FORM,
				today: "2026-12-04",
			}),
		).rejects.toMatchObject({ name: "DiagnosticError" });
	});
});

describe("expenseRecurrenceMutations.update", () => {
	it("sends only the granted columns (C-8) and requires the row", async () => {
		const chain = createQueryChain({ data: { id: RULE }, error: null });
		mockFrom.mockReturnValue(chain);

		await run(expenseRecurrenceMutations.update(), {
			id: RULE,
			amount: "1500.00",
			category: "mortgage_interest",
			unit_id: null,
			vendor_name: "",
			description: " Refinanced ",
			end_date: "2027-06-30",
		});

		expect(mockFrom).toHaveBeenCalledWith("expense_recurrences");
		expect(chain.update).toHaveBeenCalledWith({
			amount: 1500,
			vendor_name: null,
			category: "mortgage_interest",
			description: "Refinanced",
			unit_id: null,
			end_date: "2027-06-30",
		});
		expect(chain.eq).toHaveBeenCalledWith("id", RULE);
		expect(chain.single).toHaveBeenCalled();
	});

	it("clears the last date when it is emptied", async () => {
		const chain = createQueryChain({ data: { id: RULE }, error: null });
		mockFrom.mockReturnValue(chain);

		await run(expenseRecurrenceMutations.update(), {
			id: RULE,
			amount: "1500.00",
			category: "insurance",
			unit_id: UNIT,
			vendor_name: "State Farm",
			description: "",
			end_date: "",
		});

		expect(chain.update?.mock.calls[0]?.[0]).toMatchObject({
			end_date: null,
			unit_id: UNIT,
		});
	});

	it("drops a column outside the grant", async () => {
		const chain = createQueryChain({ data: { id: RULE }, error: null });
		mockFrom.mockReturnValue(chain);

		await run(expenseRecurrenceMutations.update(), {
			id: RULE,
			amount: "10.00",
			category: "utilities",
			unit_id: null,
			vendor_name: "",
			description: "",
			end_date: "",
			...{ frequency: "yearly", start_date: "2020-01-01" },
		});

		const sent = chain.update?.mock.calls[0]?.[0];
		expect(Object.keys(sent ?? {}).sort()).toEqual([
			"amount",
			"category",
			"description",
			"end_date",
			"unit_id",
			"vendor_name",
		]);
	});
});

// 20261206174533 (M7): the invariants trigger refuses a last date before the
// latest entry the rule has added, 22023, with the edit form's own words and
// the date from to_char(..., 'Mon FMDD, YYYY').
const LAST_DATE_REFUSAL = {
	code: "22023",
	message:
		"The last date must be on or after Dec 6, 2026, the date of the last entry already added.",
};

describe("expenseRecurrenceMutations.update, the last-date refusal", () => {
	it("throws it unreported (expected) for the dialog to show inline", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({ data: null, error: LAST_DATE_REFUSAL }),
		);

		await expect(
			run(expenseRecurrenceMutations.update(), {
				id: RULE,
				amount: "10.00",
				category: "utilities",
				unit_id: null,
				vendor_name: "",
				description: "",
				end_date: "2026-11-01",
			}),
		).rejects.toBe(LAST_DATE_REFUSAL);
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(
			LAST_DATE_REFUSAL,
			"recurring expenses",
			{ expected: isRecurrenceLastDateError },
		);
	});
});

describe("recurrenceLastDateRefusal", () => {
	it("rebuilds the form's copy with the refused date", () => {
		expect(recurrenceLastDateRefusal(LAST_DATE_REFUSAL)).toBe(
			LAST_DATE_REFUSAL.message,
		);
		expect(isRecurrenceLastDateError(LAST_DATE_REFUSAL)).toBe(true);
		expect(
			recurrenceLastDateRefusal({
				code: "22023",
				message:
					"The last date must be on or after Jan 31, 2027, the date of the last entry already added.",
			}),
		).toBe(
			"The last date must be on or after Jan 31, 2027, the date of the last entry already added.",
		);
	});

	it.each([
		[
			"another 22023",
			{
				code: "22023",
				message: "The last date must be on or after the first date.",
			},
		],
		[
			"the cap refusal",
			{
				code: "22023",
				message: "The first date can be at most 12 months ago.",
			},
		],
		["another code", { ...LAST_DATE_REFUSAL, code: "42501" }],
		[
			"a date that is not Postgres's Mon FMDD, YYYY",
			{
				code: "22023",
				message:
					"The last date must be on or after <b>soon</b>, the date of the last entry already added.",
			},
		],
		[
			"no date",
			{
				code: "22023",
				message:
					"The last date must be on or after , the date of the last entry already added.",
			},
		],
		["an Error with the text", new Error(LAST_DATE_REFUSAL.message)],
		["null", null],
		["a string", "22023"],
	])("is null for %s", (_name, error) => {
		expect(recurrenceLastDateRefusal(error)).toBeNull();
		expect(isRecurrenceLastDateError(error)).toBe(false);
	});
});

describe("expenseRecurrenceMutations.stop", () => {
	it("sets active to false on the one rule", async () => {
		const chain = createQueryChain({ data: { id: RULE }, error: null });
		mockFrom.mockReturnValue(chain);

		await run(expenseRecurrenceMutations.stop(), RULE);

		expect(chain.update).toHaveBeenCalledWith({ active: false });
		expect(chain.eq).toHaveBeenCalledWith("id", RULE);
		expect(chain.single).toHaveBeenCalled();
	});

	it("refuses an id that is not a uuid", async () => {
		await expect(
			run(expenseRecurrenceMutations.stop(), "rule-1"),
		).rejects.toBeInstanceOf(Error);
		expect(mockFrom).not.toHaveBeenCalled();
	});
});

describe("isRecurrenceCapError", () => {
	it("is true only for the 22023 cap refusal", () => {
		expect(
			isRecurrenceCapError({
				code: "22023",
				message: "The first date can be at most 12 months ago.",
			}),
		).toBe(true);
		expect(
			isRecurrenceCapError({
				code: "22023",
				message: "The last date must be on or after the first date.",
			}),
		).toBe(false);
		expect(
			isRecurrenceCapError({
				code: "42501",
				message: "The first date can be at most 12 months ago.",
			}),
		).toBe(false);
		expect(
			isRecurrenceCapError(
				new Error("The first date can be at most 12 months ago."),
			),
		).toBe(false);
		expect(isRecurrenceCapError(null)).toBe(false);
		expect(isRecurrenceCapError("22023")).toBe(false);
	});
});

// 66.4-22 review finding 6: a rule on a soft-deleted property never reads as
// live, whatever its `active` flag says.
describe("recurrenceStatus", () => {
	async function statusOf(overrides: Record<string, unknown>) {
		mockFrom.mockReturnValue(
			createQueryChain({ data: [rawRule(overrides)], error: null }),
		);
		const [rule] = await client().query(expenseRecurrenceQueries.list());
		if (!rule) throw new Error("a rule expected");
		return recurrenceStatus(rule);
	}

	it.each([
		["an active rule", {}, "live"],
		[
			"an active rule on its last day",
			{ end_date: "2026-12-31", next_due_date: "2026-12-31" },
			"live",
		],
		["a stopped rule", { active: false }, "stopped"],
		[
			"an active rule on a soft-deleted property",
			{ properties: { name: "Old Duplex", status: "inactive" } },
			"stopped",
		],
		[
			"an ended rule on a soft-deleted property",
			{
				end_date: "2026-06-30",
				properties: { name: "Old Duplex", status: "inactive" },
			},
			"stopped",
		],
		["a rule past its last date", { end_date: "2026-06-30" }, "ended"],
		[
			"an active rule on a sold property",
			{ properties: { name: "Sold Place", status: "sold" } },
			"live",
		],
	])("%s is %s", async (_name, overrides, status) => {
		expect(await statusOf(overrides)).toBe(status);
	});
});

// 66.4-22 review cycle 6 (M9): the database hands both dialogs a rule's date
// limits (get_expense_recurrence_bounds), computed by the helpers its
// triggers refuse by; the client only maps them.
describe("expenseRecurrenceQueries.bounds", () => {
	const BOUNDS = {
		entry_latest_date: "2026-12-31",
		entry_bound: "next_entry",
		entry_bound_date: "2027-01-01",
		latest_entry_date: "2026-12-01",
	};

	it("calls the RPC for the rule and maps its limits", async () => {
		mockRpc.mockResolvedValue({ data: BOUNDS, error: null });

		const bounds = await client().query(expenseRecurrenceQueries.bounds(RULE));

		expect(mockRpc).toHaveBeenCalledExactlyOnceWith(
			"get_expense_recurrence_bounds",
			{ p_recurrence_id: RULE },
		);
		expect(bounds).toEqual({
			entryLatestDate: "2026-12-31",
			entryBound: "next_entry",
			entryBoundDate: "2027-01-01",
			latestEntryDate: "2026-12-01",
		});
	});

	it("is null for a rule that is not the caller's", async () => {
		mockRpc.mockResolvedValue({ data: null, error: null });
		expect(
			await client().query(expenseRecurrenceQueries.bounds(RULE)),
		).toBeNull();
	});

	/** The bounds query's result for an RPC payload. */
	function boundsOf(data: unknown) {
		mockRpc.mockResolvedValue({ data, error: null });
		return client().query(expenseRecurrenceQueries.bounds(RULE));
	}

	it("maps a rule that bounds nothing to nulls", async () => {
		expect(
			await boundsOf({
				entry_latest_date: null,
				entry_bound: null,
				entry_bound_date: null,
				latest_entry_date: null,
			}),
		).toEqual({
			entryLatestDate: null,
			entryBound: null,
			entryBoundDate: null,
			latestEntryDate: null,
		});
	});

	it("throws on an unknown bound, a non-string date or a non-object", async () => {
		await expect(
			boundsOf({ ...BOUNDS, entry_bound: "soon" }),
		).rejects.toMatchObject({
			message: expect.stringContaining("invalid entry_bound 'soon'"),
		});
		await expect(
			boundsOf({ ...BOUNDS, entry_latest_date: 20261231 }),
		).rejects.toMatchObject({
			message: expect.stringContaining("'entry_latest_date' is not a string"),
		});
		await expect(boundsOf([BOUNDS])).rejects.toMatchObject({
			message: expect.stringContaining("expected a row object"),
		});
	});

	it("reports an RPC error through handlePostgrestError", async () => {
		mockRpc.mockResolvedValue({ data: null, error: { code: "42501" } });
		await expect(
			client().query(expenseRecurrenceQueries.bounds(RULE)),
		).rejects.toBeDefined();
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(
			{ code: "42501" },
			"recurring expenses",
		);
	});

	it("sits under the recurring rules' key, which every expense write refreshes", () => {
		expect(expenseRecurrenceQueries.bounds(RULE).queryKey).toEqual([
			...expenseKeys.recurrences(),
			RULE,
			"bounds",
		]);
	});
});
