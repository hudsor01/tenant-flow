/**
 * 66.4 EXP-01, EXP-03, UI-SPEC S1 (UI-01..UI-03, UI-21): the /expenses page.
 *
 * Pins the header, the Expenses / Recurring tabs in `?tab=`, the URL filters
 * (what they send to the server, what an invalid value does, Clear filters),
 * the exact count line and the cap note, every state of the States Matrix,
 * the add and edit dialogs, and the delete confirmation.
 *
 * nuqs is replaced by an in-memory URL so a write re-renders the page with
 * the new value, as the real adapter does.
 */

import {
	keepPreviousData,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import type { VirtualItem } from "@tanstack/react-virtual";
import {
	render as rtlRender,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExpensesPage from "#app/(owner)/expenses/page";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { render } from "#test/utils/test-render";

const PROPERTY = "00000000-0000-4000-8000-0000000000a1";
const OTHER_PROPERTY = "00000000-0000-4000-8000-0000000000a2";

const mocks = vi.hoisted(() => {
	const url = new Map<string, string>();
	const listeners = new Set<() => void>();
	return {
		url,
		listeners,
		notify: () => {
			for (const listener of listeners) listener();
		},
		from: vi.fn(),
		chains: [] as Array<{
			table: string;
			chain: Record<string, ReturnType<typeof vi.fn>>;
		}>,
		dialogProps: vi.fn(),
		deleteExpense: vi.fn(),
		deletePending: false,
	};
});

vi.mock("nuqs", async () => {
	const actual = await vi.importActual<typeof import("nuqs")>("nuqs");
	const { useSyncExternalStore } =
		await vi.importActual<typeof import("react")>("react");
	type Parser = {
		parse: (value: string) => unknown;
		serialize?: (value: unknown) => string;
		defaultValue?: unknown;
	};
	const subscribe = (listener: () => void) => {
		mocks.listeners.add(listener);
		return () => mocks.listeners.delete(listener);
	};
	return {
		...actual,
		useQueryState: (key: string, parser: Parser) => {
			const raw = useSyncExternalStore(
				subscribe,
				() => mocks.url.get(key) ?? null,
			);
			const parsed = raw === null ? null : parser.parse(raw);
			const value = parsed ?? parser.defaultValue ?? null;
			const setValue = async (next: unknown) => {
				// nuqs clears a param set to its default (clearOnDefault).
				if (next === null || next === parser.defaultValue) {
					mocks.url.delete(key);
				} else {
					mocks.url.set(
						key,
						parser.serialize ? parser.serialize(next) : String(next),
					);
				}
				mocks.notify();
				return new URLSearchParams();
			};
			return [value, setValue];
		},
	};
});

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));

vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: ({ count }: { count: number }) => ({
		getTotalSize: () => count * 64,
		getVirtualItems: (): VirtualItem[] =>
			Array.from({ length: count }, (_, index) => ({
				index,
				start: index * 64,
				size: 64,
				end: index * 64 + 64,
				key: index,
				lane: 0,
			})),
		measureElement: () => undefined,
	}),
}));

// The dialog and the recurring card have their own tests; here only what
// the page hands them matters.
vi.mock("#components/expenses/expense-dialog", () => ({
	ExpenseDialog: (props: {
		mode: string;
		expense?: ExpenseRow;
		photo?: File | null;
		open: boolean;
		onOpenChange: (open: boolean) => void;
	}) => {
		mocks.dialogProps(props);
		return props.open ? (
			<div role="dialog" aria-label={`${props.mode} expense dialog`}>
				{props.expense?.description ?? props.mode}
				{props.photo ? <p>{`Photo: ${props.photo.name}`}</p> : null}
				<button type="button" onClick={() => props.onOpenChange(false)}>
					Close
				</button>
			</div>
		) : null;
	},
}));

vi.mock("#components/expenses/recurring-expenses-card", () => ({
	RecurringExpensesCard: ({
		onAddExpense,
	}: {
		onAddExpense: (() => void) | null;
	}) => (
		<section aria-label="Recurring expenses card">
			{onAddExpense === null ? (
				<p>No add without a property</p>
			) : (
				<button type="button" onClick={onAddExpense}>
					Add a recurring expense
				</button>
			)}
		</section>
	),
}));

vi.mock("#hooks/api/use-expense-mutations", () => ({
	useDeleteExpenseMutation: () => ({
		mutateAsync: mocks.deleteExpense,
		isPending: mocks.deletePending,
	}),
}));

const PROPERTIES = [
	{
		id: PROPERTY,
		name: "Maple Court",
		address_line1: "1 Maple Ct",
		city: "Austin",
		state: "TX",
	},
	{
		id: OTHER_PROPERTY,
		name: "Oak House",
		address_line1: "2 Oak St",
		city: "Austin",
		state: "TX",
	},
];

/** An expense as PostgREST returns it (the list's mapper reads this shape). */
function rawExpense(overrides: Record<string, unknown> = {}) {
	return {
		id: "00000000-0000-4000-8000-0000000000c1",
		amount: 1450,
		description: "December mortgage",
		expense_date: "2026-12-01",
		vendor_name: "First Bank",
		category: "mortgage_interest",
		property_id: PROPERTY,
		unit_id: null,
		maintenance_request_id: null,
		recurrence_id: "00000000-0000-4000-8000-0000000000e1",
		status: "active",
		created_at: "2026-12-01T00:00:00+00:00",
		properties: { name: "Maple Court", status: "active" },
		units: null,
		...overrides,
	};
}

const EXPENSES = [
	rawExpense(),
	rawExpense({
		id: "00000000-0000-4000-8000-0000000000c2",
		amount: 210.5,
		description: "Water heater",
		expense_date: "2026-11-15",
		vendor_name: "ABC Plumbing",
		category: "repairs",
		recurrence_id: null,
		split_id: null,
	}),
];

type Served = { data: unknown; error?: unknown; count?: number };

/** A soft-deleted property: its expenses stay (D-28). */
const DELETED_PROPERTY = "00000000-0000-4000-8000-0000000000a3";
const DELETED_PROPERTIES = [{ id: DELETED_PROPERTY, name: "Gamma Flats" }];

function serve({
	properties = { data: PROPERTIES } as Served,
	deletedProperties = { data: [] } as Served,
	expenses = { data: EXPENSES, count: EXPENSES.length } as Served,
} = {}) {
	mocks.from.mockImplementation((table: string) => {
		const chain = createQueryChain(
			table === "properties" ? properties : expenses,
		);
		if (table === "properties") {
			// The deleted-property list is the read that asks for
			// status = inactive; the active list excludes it.
			const deleted = createQueryChain(deletedProperties);
			chain.eq = vi.fn((column: string, value: unknown) =>
				column === "status" && value === "inactive" ? deleted : chain,
			);
		}
		mocks.chains.push({ table, chain });
		return chain;
	});
}

/** The last expenses query's chain. */
function lastExpensesChain() {
	const found = mocks.chains.filter((c) => c.table === "expenses").at(-1);
	if (!found) throw new Error("no expenses query ran");
	return found.chain;
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.url.clear();
	mocks.chains.length = 0;
	mocks.deletePending = false;
	mocks.deleteExpense.mockResolvedValue(undefined);
	serve();
});

function renderPage(params: Record<string, string> = {}) {
	for (const [key, value] of Object.entries(params)) mocks.url.set(key, value);
	return render(<ExpensesPage />);
}

async function findCount() {
	return screen.findByRole("status");
}

describe("ExpensesPage, header and tabs", () => {
	it("titles the page and links the report and Add expense", async () => {
		renderPage();
		expect(
			await screen.findByRole("heading", { level: 1, name: "Expenses" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Every cost you record for your rentals, by property and category.",
			),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Expense Report" }),
		).toHaveAttribute("href", "/reports/expenses");
		expect(screen.getAllByRole("button", { name: "Add expense" })).toHaveLength(
			1,
		);
	});

	it("opens the dialog in standalone mode from Add expense", async () => {
		const user = userEvent.setup();
		renderPage();
		await user.click(
			await screen.findByRole("button", { name: "Add expense" }),
		);
		expect(
			screen.getByRole("dialog", { name: "standalone expense dialog" }),
		).toBeInTheDocument();
	});

	it("starts on Expenses with no ?tab=, and Recurring writes ?tab=recurring", async () => {
		const user = userEvent.setup();
		renderPage();
		expect(
			await screen.findByRole("tab", { name: "Expenses", selected: true }),
		).toBeInTheDocument();
		await user.click(screen.getByRole("tab", { name: "Recurring" }));
		expect(mocks.url.get("tab")).toBe("recurring");
		expect(
			await screen.findByRole("region", { name: "Recurring expenses card" }),
		).toBeInTheDocument();
		await user.click(screen.getByRole("tab", { name: "Expenses" }));
		expect(mocks.url.has("tab")).toBe(false);
	});

	it("opens the add dialog from the Recurring tab's card", async () => {
		const user = userEvent.setup();
		renderPage({ tab: "recurring" });
		await user.click(
			await screen.findByRole("button", { name: "Add a recurring expense" }),
		);
		expect(
			screen.getByRole("dialog", { name: "standalone expense dialog" }),
		).toBeInTheDocument();
	});

	it("does not fetch expenses on the Recurring tab", async () => {
		renderPage({ tab: "recurring" });
		await screen.findByRole("region", { name: "Recurring expenses card" });
		expect(mocks.chains.some((c) => c.table === "expenses")).toBe(false);
	});
});

describe("ExpensesPage, filters", () => {
	it("sends every URL filter to the server, latest date first, capped at 1000", async () => {
		renderPage({
			property: PROPERTY,
			category: "insurance",
			from: "2026-01-01",
			to: "2026-06-30",
		});
		await findCount();
		const chain = lastExpensesChain();
		expect(chain.eq).toHaveBeenCalledWith("property_id", PROPERTY);
		expect(chain.eq).toHaveBeenCalledWith("category", "insurance");
		expect(chain.gte).toHaveBeenCalledWith("expense_date", "2026-01-01");
		expect(chain.lte).toHaveBeenCalledWith("expense_date", "2026-06-30");
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
		expect(chain.order).toHaveBeenCalledWith("expense_date", {
			ascending: false,
		});
		expect(chain.range).toHaveBeenCalledWith(0, 999);
		// The page prints the exact count of every match.
		expect(chain.select?.mock.calls[0]?.[1]).toEqual({ count: "exact" });
	});

	it("filters nothing on values that are not a property, category or day, and drops them from the URL", async () => {
		renderPage({
			property: "all",
			category: "Plumbing",
			from: "yesterday",
			to: "2026-13-45",
		});
		await findCount();
		const chain = lastExpensesChain();
		expect(chain.eq).not.toHaveBeenCalled();
		expect(chain.gte).not.toHaveBeenCalled();
		expect(chain.lte).not.toHaveBeenCalled();
		await waitFor(() => expect([...mocks.url.keys()]).toEqual([]));
		expect(
			screen.queryByRole("button", { name: "Clear filters" }),
		).not.toBeInTheDocument();
	});

	it("reads a range given backwards as the days between, and swaps it in the URL", async () => {
		renderPage({ from: "2026-12-01", to: "2026-01-01" });
		await findCount();
		const chain = lastExpensesChain();
		expect(chain.gte).toHaveBeenCalledWith("expense_date", "2026-01-01");
		expect(chain.lte).toHaveBeenCalledWith("expense_date", "2026-12-01");
		await waitFor(() => expect(mocks.url.get("from")).toBe("2026-01-01"));
		expect(mocks.url.get("to")).toBe("2026-12-01");
	});

	it("shows a range given backwards in the date picker as the list reads it", async () => {
		mocks.url.set("from", "2026-12-01");
		mocks.url.set("to", "2026-01-01");
		// The address bar is not swapped yet (its write held): the picker
		// still shows the range the list filters on.
		const write = mocks.url.set.bind(mocks.url);
		const held = vi
			.spyOn(mocks.url, "set")
			.mockImplementation((key, value) =>
				key === "from" || key === "to" ? mocks.url : write(key, value),
			);
		renderPage();
		await findCount();
		expect(mocks.url.get("from")).toBe("2026-12-01");
		held.mockRestore();
		expect(
			screen.getByRole("button", { name: /Filter by date range/ }),
		).toHaveTextContent("Jan 1, 2026 – Dec 1, 2026");
	});

	it("writes the chosen property and category to the URL, and All clears them", async () => {
		const user = userEvent.setup();
		renderPage();
		await findCount();
		await user.click(
			screen.getByRole("combobox", { name: "Filter by property" }),
		);
		await user.click(screen.getByRole("option", { name: "Oak House" }));
		expect(mocks.url.get("property")).toBe(OTHER_PROPERTY);
		await waitFor(() =>
			expect(lastExpensesChain().eq).toHaveBeenCalledWith(
				"property_id",
				OTHER_PROPERTY,
			),
		);

		await user.click(
			screen.getByRole("combobox", { name: "Filter by category" }),
		);
		const options = screen
			.getAllByRole("option")
			.map((option) => option.textContent);
		expect(options[0]).toBe("All categories");
		expect(options.at(-1)).toBe("Other");
		await user.click(screen.getByRole("option", { name: "Insurance" }));
		expect(mocks.url.get("category")).toBe("insurance");

		await user.click(
			screen.getByRole("combobox", { name: "Filter by property" }),
		);
		await user.click(screen.getByRole("option", { name: "All properties" }));
		expect(mocks.url.has("property")).toBe(false);
	});

	it("shows Clear filters only while a filter is set, and it clears all four", async () => {
		const user = userEvent.setup();
		renderPage({
			property: PROPERTY,
			category: "insurance",
			from: "2026-01-01",
			to: "2026-06-30",
		});
		await findCount();
		await user.click(screen.getByRole("button", { name: "Clear filters" }));
		expect([...mocks.url.keys()]).toEqual([]);
		expect(
			screen.queryByRole("button", { name: "Clear filters" }),
		).not.toBeInTheDocument();
	});

	it("names the date range control", async () => {
		renderPage();
		await findCount();
		expect(
			screen.getByRole("button", { name: /Filter by date range/ }),
		).toHaveTextContent("Any date");
	});
});

describe("ExpensesPage, the list", () => {
	it("announces the exact count from the server", async () => {
		renderPage();
		expect(await findCount()).toHaveTextContent("2 expenses");
		expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
			"2 expenses",
		);
	});

	it("says expense for one", async () => {
		serve({ expenses: { data: [EXPENSES[0]], count: 1 } });
		renderPage();
		expect(await findCount()).toHaveTextContent(/^1 expense$/);
	});

	it("says how many there are past the cap", async () => {
		serve({ expenses: { data: EXPENSES, count: 1500 } });
		renderPage();
		expect(await findCount()).toHaveTextContent("1,500 expenses");
		expect(
			screen.getByText(
				"Showing the 1,000 latest-dated of 1,500 expenses. Narrow the dates to see earlier ones.",
			),
		).toBeInTheDocument();
	});

	it("shows no cap note when every match is listed", async () => {
		renderPage();
		await findCount();
		expect(screen.queryByText(/latest-dated of/)).not.toBeInTheDocument();
	});

	it("lists the rows in the virtualized table", async () => {
		renderPage();
		await findCount();
		const table = screen.getByRole("table");
		expect(table).toHaveAttribute("aria-rowcount", "3");
		expect(
			within(table).getByRole("button", { name: /^December mortgage,/ }),
		).toBeInTheDocument();
		expect(
			within(table).getByRole("button", { name: /^Water heater,/ }),
		).toBeInTheDocument();
	});

	// Phase 77 RECEIPT-01.
	it("opens the add form with the receipt just photographed, and a plain add without it", async () => {
		const user = userEvent.setup();
		renderPage();
		await user.upload(
			await screen.findByLabelText("Photograph a receipt", {
				selector: "input",
			}),
			new File(["x"], "image.jpg", { type: "image/jpeg" }),
		);
		const dialog = await screen.findByRole("dialog", {
			name: "standalone expense dialog",
		});
		expect(dialog).toHaveTextContent(
			/Photo: Receipt photo \d{4}-\d\d-\d\d\.jpg/,
		);
		await user.click(within(dialog).getByRole("button", { name: "Close" }));
		await user.click(screen.getByRole("button", { name: "Add expense" }));
		expect(
			await screen.findByRole("dialog", { name: "standalone expense dialog" }),
		).not.toHaveTextContent("Photo:");
	});

	it("opens a row in the edit dialog", async () => {
		const user = userEvent.setup();
		renderPage();
		await user.click(
			await screen.findByRole("button", { name: /^Water heater,/ }),
		);
		const dialog = screen.getByRole("dialog", { name: "edit expense dialog" });
		expect(dialog).toHaveTextContent("Water heater");
		expect(mocks.dialogProps).toHaveBeenLastCalledWith(
			expect.objectContaining({
				mode: "edit",
				open: true,
				expense: expect.objectContaining({ id: EXPENSES[1]!.id }),
			}),
		);
	});

	// 66.4-22 review cycle 14: once a save moves the row out of the filtered
	// list, the dialog keeps the latest row read, not the one first clicked.
	it("keeps the latest row read in the edit dialog once the row leaves the list", async () => {
		const user = userEvent.setup();
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		rtlRender(
			<QueryClientProvider client={queryClient}>
				<ExpensesPage />
			</QueryClientProvider>,
		);
		await user.click(
			await screen.findByRole("button", { name: /^Water heater,/ }),
		);
		const dialog = () =>
			screen.getByRole("dialog", { name: "edit expense dialog" });
		expect(dialog()).toHaveTextContent("Water heater");

		const resaved = [
			EXPENSES[0]!,
			{ ...EXPENSES[1]!, description: "Water heater, resaved" },
		];
		serve({ expenses: { data: resaved, count: resaved.length } });
		await queryClient.refetchQueries();
		await waitFor(() =>
			expect(dialog()).toHaveTextContent("Water heater, resaved"),
		);

		serve({ expenses: { data: [EXPENSES[0]!], count: 1 } });
		await queryClient.refetchQueries();
		await waitFor(() =>
			expect(
				screen.queryByRole("button", { name: /^Water heater/ }),
			).toBeNull(),
		);
		expect(dialog()).toHaveTextContent("Water heater, resaved");
	});
});

describe("ExpensesPage, states", () => {
	it("asks for a property first when the owner has no property and no expense", async () => {
		serve({ properties: { data: [] }, expenses: { data: [], count: 0 } });
		renderPage();
		expect(await screen.findByText("Add a property first")).toBeInTheDocument();
		expect(
			screen.getByRole("heading", { level: 1, name: "Expenses" }),
		).toBeInTheDocument();
		expect(
			screen.getByText("Expenses are recorded against one of your properties."),
		).toBeInTheDocument();
		// The header's and the empty state's: adding starts with a property.
		const links = screen.getAllByRole("link", { name: "Add property" });
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link).toHaveAttribute("href", "/properties/new");
		}
		expect(
			screen.queryByRole("button", { name: "Add expense" }),
		).not.toBeInTheDocument();
		expect(screen.queryByText("No expenses yet")).not.toBeInTheDocument();
	});

	it("invites the first expense when there are none and no filters", async () => {
		const user = userEvent.setup();
		serve({ expenses: { data: [], count: 0 } });
		renderPage();
		expect(await screen.findByText("No expenses yet")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Record what your rentals cost: mortgage interest, insurance, property tax, HOA fees, utilities, repairs and more. Every expense counts in your reports.",
			),
		).toBeInTheDocument();
		expect(await findCount()).toHaveTextContent("0 expenses");
		const addButtons = screen.getAllByRole("button", { name: "Add expense" });
		expect(addButtons).toHaveLength(2);
		await user.click(addButtons[1]!);
		expect(
			screen.getByRole("dialog", { name: "standalone expense dialog" }),
		).toBeInTheDocument();
	});

	it("says when the filters match nothing, with Clear filters", async () => {
		const user = userEvent.setup();
		serve({ expenses: { data: [], count: 0 } });
		renderPage({ category: "insurance" });
		expect(
			await screen.findByText("No expenses match these filters"),
		).toBeInTheDocument();
		expect(screen.queryByText("No expenses yet")).not.toBeInTheDocument();
		const clears = screen.getAllByRole("button", { name: "Clear filters" });
		expect(clears).toHaveLength(2);
		await user.click(clears[1]!);
		expect(mocks.url.has("category")).toBe(false);
	});

	it("offers Try again when the list fails, never the raw error", async () => {
		const user = userEvent.setup();
		serve({
			expenses: {
				data: null,
				error: {
					message: "permission denied for table expenses",
					code: "42501",
				},
			},
		});
		renderPage();
		expect(
			await screen.findByText("Couldn't load your expenses."),
		).toBeInTheDocument();
		expect(screen.queryByText(/permission denied/)).not.toBeInTheDocument();
		const before = mocks.chains.filter((c) => c.table === "expenses").length;
		serve();
		await user.click(screen.getByRole("button", { name: "Try again" }));
		await waitFor(() =>
			expect(
				mocks.chains.filter((c) => c.table === "expenses").length,
			).toBeGreaterThan(before),
		);
		expect(await screen.findByRole("table")).toBeInTheDocument();
		// The header's Add expense stays usable through the error.
		expect(screen.getByRole("button", { name: "Add expense" })).toBeEnabled();
	});
});

describe("ExpensesPage, delete", () => {
	async function openDelete(name: RegExp) {
		const user = userEvent.setup();
		renderPage();
		const row = (await screen.findByRole("button", { name })).closest("tr")!;
		await user.click(
			within(row).getByRole("button", { name: /^Actions for / }),
		);
		await user.click(screen.getByRole("menuitem", { name: "Delete expense" }));
		return user;
	}

	it("confirms with the expense's name, amount and date", async () => {
		await openDelete(/^Water heater,/);
		const dialog = screen.getByRole("alertdialog");
		expect(
			within(dialog).getByText("Delete this expense?"),
		).toBeInTheDocument();
		expect(
			within(dialog).getByText(
				"Water heater, $210.50 on Nov 15, 2026. It's removed from your expenses and reports. Receipts attached to it stay in your Documents vault.",
			),
		).toBeInTheDocument();
		expect(
			within(dialog).getByRole("button", { name: "Delete expense" }),
		).toBeInTheDocument();
	});

	it("says the other parts of a split receipt stay", async () => {
		serve({
			expenses: {
				data: [
					rawExpense({
						recurrence_id: null,
						split_id: "00000000-0000-4000-8000-0000000000f9",
					}),
				],
				count: 1,
			},
		});
		await openDelete(/^December mortgage,/);
		expect(screen.getByRole("alertdialog")).toHaveTextContent(
			"The other parts of this split receipt stay.",
		);
	});

	it("says a recurring entry won't be added again", async () => {
		await openDelete(/^December mortgage,/);
		expect(
			within(screen.getByRole("alertdialog")).getByText(
				/Receipts attached to it stay in your Documents vault\. This entry won't be added again\.$/,
			),
		).toBeInTheDocument();
	});

	it("soft-deletes the expense on confirm and sends focus to the list heading", async () => {
		const user = await openDelete(/^Water heater,/);
		await user.click(screen.getByRole("button", { name: "Delete expense" }));
		expect(mocks.deleteExpense).toHaveBeenCalledWith(EXPENSES[1]!.id);
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
		await waitFor(() =>
			expect(screen.getByRole("heading", { level: 2 })).toHaveFocus(),
		);
	});

	it("stays open when the delete fails, so the owner can try again", async () => {
		mocks.deleteExpense.mockRejectedValueOnce(new Error("network"));
		const user = await openDelete(/^Water heater,/);
		await user.click(screen.getByRole("button", { name: "Delete expense" }));
		expect(mocks.deleteExpense).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Delete expense" }));
		expect(mocks.deleteExpense).toHaveBeenCalledTimes(2);
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
	});

	it("deletes nothing on Cancel", async () => {
		const user = await openDelete(/^Water heater,/);
		await user.click(screen.getByRole("button", { name: "Cancel" }));
		expect(mocks.deleteExpense).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
	});
});

/**
 * 66.4-22 review cycle 3, the soft-deleted property class: a deleted
 * property's expenses are kept and counted (D-28), so the page lists, filters,
 * edits and deletes them, names the property "(deleted)", and never hides
 * them behind "Add a property first".
 */
describe("ExpensesPage, expenses on soft-deleted properties", () => {
	const ON_DELETED = [
		rawExpense({
			property_id: DELETED_PROPERTY,
			properties: { name: "Gamma Flats", status: "inactive" },
		}),
	];

	it("lists a deleted property's expenses when no property is active, with Add property", async () => {
		const user = userEvent.setup();
		serve({
			properties: { data: [] },
			deletedProperties: { data: DELETED_PROPERTIES },
			expenses: { data: ON_DELETED, count: 1 },
		});
		renderPage();
		expect(await findCount()).toHaveTextContent("1 expense");
		expect(screen.getAllByText("Gamma Flats (deleted)").length).toBeGreaterThan(
			0,
		);
		expect(screen.queryByText("Add a property first")).not.toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Add property" })).toHaveAttribute(
			"href",
			"/properties/new",
		);
		expect(
			screen.queryByRole("button", { name: "Add expense" }),
		).not.toBeInTheDocument();

		// Edit and delete still reach the row.
		await user.click(
			screen.getByRole("button", {
				name: "Actions for December mortgage, Dec 1, 2026",
			}),
		);
		expect(
			screen.getByRole("menuitem", { name: "Edit expense" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("menuitem", { name: "Delete expense" }),
		).toBeInTheDocument();

		await user.keyboard("{Escape}");

		// The Recurring tab is there, and its card offers no Add expense.
		await user.click(await screen.findByRole("tab", { name: "Recurring" }));
		expect(
			await screen.findByText("No add without a property"),
		).toBeInTheDocument();
	});

	it("offers each deleted property in the filter after the active ones, named deleted", async () => {
		const user = userEvent.setup();
		serve({ deletedProperties: { data: DELETED_PROPERTIES } });
		renderPage();
		await findCount();
		await user.click(
			screen.getByRole("combobox", { name: "Filter by property" }),
		);
		expect(
			screen.getAllByRole("option").map((option) => option.textContent),
		).toEqual([
			"All properties",
			"Maple Court",
			"Oak House",
			"Gamma Flats (deleted)",
		]);
		await user.click(
			screen.getByRole("option", { name: "Gamma Flats (deleted)" }),
		);
		expect(mocks.url.get("property")).toBe(DELETED_PROPERTY);
		await waitFor(() =>
			expect(lastExpensesChain().eq).toHaveBeenCalledWith(
				"property_id",
				DELETED_PROPERTY,
			),
		);
	});

	it("labels a ?property= of a deleted property truthfully and keeps it", async () => {
		serve({
			deletedProperties: { data: DELETED_PROPERTIES },
			expenses: { data: ON_DELETED, count: 1 },
		});
		renderPage({ property: DELETED_PROPERTY });
		await findCount();
		expect(
			screen.getByRole("combobox", { name: "Filter by property" }),
		).toHaveTextContent("Gamma Flats (deleted)");
		expect(lastExpensesChain().eq).toHaveBeenCalledWith(
			"property_id",
			DELETED_PROPERTY,
		);
		expect(mocks.url.get("property")).toBe(DELETED_PROPERTY);
	});

	// 66.4-22 review cycle 31: while a new filter loads, the previous
	// filters' rows stay on screen, but not their count or note.
	it("announces no count of the previous filters while the new ones load", async () => {
		const user = userEvent.setup();
		let expenseReads = 0;
		mocks.from.mockImplementation((table: string) => {
			const chain = createQueryChain(
				table === "properties"
					? { data: PROPERTIES }
					: { data: EXPENSES, count: 2345 },
			);
			if (table === "properties") {
				const deleted = createQueryChain({ data: [] });
				chain.eq = vi.fn((column: string, value: unknown) =>
					column === "status" && value === "inactive" ? deleted : chain,
				);
			} else {
				expenseReads += 1;
				// The first read answers; the filtered one never does.
				if (expenseReads > 1) chain.range = vi.fn(() => new Promise(() => {}));
			}
			mocks.chains.push({ table, chain });
			return chain;
		});
		// As the app's QueryProvider: the previous result stays while the
		// next loads.
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: { retry: false, placeholderData: keepPreviousData },
			},
		});
		rtlRender(
			<QueryClientProvider client={queryClient}>
				<ExpensesPage />
			</QueryClientProvider>,
		);
		const status = await findCount();
		await waitFor(() => expect(status).toHaveTextContent("2,345 expenses"));
		expect(
			screen.getByText(/latest-dated of 2,345 expenses/),
		).toBeInTheDocument();

		await user.click(
			screen.getByRole("combobox", { name: "Filter by category" }),
		);
		await user.click(screen.getByRole("option", { name: "Utilities" }));

		await waitFor(() => expect(status).toHaveTextContent(/^Expenses$/));
		expect(screen.queryByText(/latest-dated of/)).toBeNull();
	});

	// 66.4-22 review cycle 28: the list is filtered before the deleted
	// properties load; the filter says so rather than showing nothing.
	it("labels a ?property= its lists have not named yet, and one whose list failed", async () => {
		serve({
			deletedProperties: {
				data: null,
				error: { code: "57014", message: "timeout", details: null, hint: null },
			},
			expenses: { data: ON_DELETED, count: 1 },
		});
		renderPage({ property: DELETED_PROPERTY });
		await findCount();
		const trigger = screen.getByRole("combobox", {
			name: "Filter by property",
		});
		await waitFor(() =>
			expect(trigger).toHaveTextContent("Property name unavailable"),
		);
		expect(mocks.url.get("property")).toBe(DELETED_PROPERTY);
	});

	it("labels a ?property= while the deleted properties load", async () => {
		serve({
			deletedProperties: { data: DELETED_PROPERTIES },
			expenses: { data: ON_DELETED, count: 1 },
		});
		mocks.from.mockImplementation((table: string) => {
			const chain = createQueryChain(
				table === "properties"
					? { data: PROPERTIES }
					: { data: ON_DELETED, count: 1 },
			);
			if (table === "properties") {
				// The deleted-property read never answers.
				const pending = createQueryChain({ data: [] });
				pending.limit = vi.fn(() => new Promise(() => {}));
				chain.eq = vi.fn((column: string, value: unknown) =>
					column === "status" && value === "inactive" ? pending : chain,
				);
			}
			mocks.chains.push({ table, chain });
			return chain;
		});
		renderPage({ property: DELETED_PROPERTY });
		await findCount();
		expect(
			screen.getByRole("combobox", { name: "Filter by property" }),
		).toHaveTextContent("Loading property…");
	});

	// 66.4-22 review cycle 13: a property added in another tab is missing
	// from lists cached before it; they are read again before the id goes.
	it("keeps a ?property= that fresh cached lists predate, once they are read again", async () => {
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
			},
		});
		queryClient.setQueryData(propertyQueries.selectOptions().queryKey, []);
		queryClient.setQueryData(
			propertyQueries.deletedSelectOptions().queryKey,
			[],
		);
		mocks.url.set("property", PROPERTY);
		rtlRender(
			<QueryClientProvider client={queryClient}>
				<ExpensesPage />
			</QueryClientProvider>,
		);

		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Filter by property" }),
			).toHaveTextContent("Maple Court"),
		);
		expect(mocks.url.get("property")).toBe(PROPERTY);
	});

	it("drops a ?property= that is none of the owner's properties", async () => {
		renderPage({ property: "00000000-0000-4000-8000-0000000000ff" });
		await findCount();
		await waitFor(() => expect(mocks.url.has("property")).toBe(false));
		expect(
			screen.getByRole("combobox", { name: "Filter by property" }),
		).toHaveTextContent("All properties");
	});
});
