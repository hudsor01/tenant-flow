/**
 * 66.4 EXP-01, UI-SPEC S5 (UI-16): a property's Expenses card.
 *
 * Pins the query (this property, the 5 latest-dated, from the first row), the
 * loading, error and empty states, each row's two lines and amount, the
 * View all expenses link to the filtered /expenses page, and that Add expense
 * opens the shared dialog with this property locked.
 */
import { keepPreviousData } from "@tanstack/react-query";
import {
	act,
	render as rtlRender,
	screen,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { createTestWrapper, render } from "#test/utils/test-render";
import { PropertyExpensesCard } from "../property-expenses-card";

const PROPERTY = "00000000-0000-4000-8000-0000000000a1";
const UNIT = "00000000-0000-4000-8000-0000000000b1";
const OTHER_PROPERTY = "00000000-0000-4000-8000-0000000000a2";

const mocks = vi.hoisted(() => ({
	from: vi.fn(),
	chain: null as Record<string, ReturnType<typeof vi.fn>> | null,
	dialogProps: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));

// The dialog has its own tests (expense-dialog.test.tsx); here only what the
// card hands it matters.
vi.mock("#components/expenses/expense-dialog", () => ({
	ExpenseDialog: (props: {
		mode: string;
		propertyId: string;
		propertyName: string;
		open: boolean;
		onOpenChange: (open: boolean) => void;
	}) => {
		mocks.dialogProps(props);
		return props.open ? (
			<div role="dialog" aria-label="Add expense">
				{`${props.mode} ${props.propertyId} ${props.propertyName}`}
				<button type="button" onClick={() => props.onOpenChange(false)}>
					Close
				</button>
			</div>
		) : null;
	},
}));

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
		recurrence_id: null,
		split_id: null,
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
		description: null,
		vendor_name: null,
		category: "hoa",
		expense_date: "2026-11-15",
		unit_id: UNIT,
		units: { unit_number: "4B" },
	}),
];

function serve(result: { data: unknown; error?: unknown; count?: number }) {
	mocks.from.mockImplementation(() => {
		const chain = createQueryChain(result);
		mocks.chain = chain;
		return chain;
	});
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.chain = null;
	serve({ data: EXPENSES, count: 2 });
});

function renderCard() {
	return render(
		<PropertyExpensesCard
			propertyId={PROPERTY}
			propertyName="Maple Court"
			propertyStatus="active"
		/>,
	);
}

describe("PropertyExpensesCard, header", () => {
	it("names the card and says how many expenses it lists", async () => {
		renderCard();
		expect(
			screen.getByRole("heading", { level: 2, name: "Expenses" }),
		).toBeInTheDocument();
		expect(
			screen.getByText("The 5 latest-dated expenses on this property."),
		).toBeInTheDocument();
		await screen.findByRole("list");
	});

	it("links View all expenses to the expenses page filtered to this property", async () => {
		renderCard();
		expect(
			screen.getByRole("link", { name: "View all expenses" }),
		).toHaveAttribute("href", `/expenses?property=${PROPERTY}`);
		await screen.findByRole("list");
	});

	it("opens the shared dialog with this property locked, and closes it", async () => {
		const user = userEvent.setup();
		renderCard();
		await screen.findByRole("list");
		expect(screen.queryByRole("dialog")).toBeNull();

		await user.click(screen.getByRole("button", { name: "Add expense" }));
		const dialog = screen.getByRole("dialog", { name: "Add expense" });
		expect(dialog).toHaveTextContent(`property ${PROPERTY} Maple Court`);
		expect(mocks.dialogProps).toHaveBeenLastCalledWith(
			expect.objectContaining({
				mode: "property",
				propertyId: PROPERTY,
				propertyName: "Maple Court",
				propertyStatus: "active",
				open: true,
			}),
		);

		await user.click(within(dialog).getByRole("button", { name: "Close" }));
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	// 66.4-22 review cycle 3: a soft-deleted property's page is reachable by
	// its URL; the card hands the dialog its status, which names it
	// "(deleted)" and offers no Repeat.
	it("hands the dialog a soft-deleted property's status", async () => {
		const user = userEvent.setup();
		render(
			<PropertyExpensesCard
				propertyId={PROPERTY}
				propertyName="Maple Court"
				propertyStatus="inactive"
			/>,
		);
		await screen.findByRole("list");
		await user.click(screen.getByRole("button", { name: "Add expense" }));
		expect(mocks.dialogProps).toHaveBeenLastCalledWith(
			expect.objectContaining({ propertyStatus: "inactive", open: true }),
		);
	});
});

describe("PropertyExpensesCard, query", () => {
	it("reads this property's 5 latest-dated expenses, excluding deleted ones", async () => {
		renderCard();
		await screen.findByRole("list");

		expect(mocks.from).toHaveBeenCalledWith("expenses");
		const chain = mocks.chain;
		expect(chain).not.toBeNull();
		expect(chain?.["eq"]).toHaveBeenCalledWith("property_id", PROPERTY);
		expect(chain?.["neq"]).toHaveBeenCalledWith("status", "inactive");
		expect(chain?.["order"]).toHaveBeenCalledWith("expense_date", {
			ascending: false,
		});
		expect(chain?.["range"]).toHaveBeenCalledWith(0, 4);
		// The card never prints a total, so no count runs (review cycle 3).
		expect(chain?.["select"]?.mock.calls[0]?.[1]).toBeUndefined();
	});
});

describe("PropertyExpensesCard, states", () => {
	it("shows three skeleton rows while the expenses load", () => {
		mocks.from.mockImplementation(() => {
			const chain = createQueryChain({ data: [] });
			// The list's last call never settles: the query stays pending.
			chain["range"] = vi.fn(() => new Promise(() => undefined));
			return chain;
		});
		renderCard();
		expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
		expect(screen.queryByRole("list")).toBeNull();
	});

	// The app keeps previous data (keepPreviousData) and the query is keyed by
	// property id: moving to another property must not show the last one's
	// rows under this card while its own load.
	it("never shows the previous property's rows while the next one loads", async () => {
		const { rerender } = render(
			<PropertyExpensesCard
				propertyId={PROPERTY}
				propertyName="Maple Court"
				propertyStatus="active"
			/>,
			{
				queryClientConfig: {
					defaultOptions: {
						queries: { retry: false, placeholderData: keepPreviousData },
					},
				},
			},
		);
		expect(await screen.findByText("December mortgage")).toBeInTheDocument();

		mocks.from.mockImplementation(() => {
			const chain = createQueryChain({ data: [] });
			chain["range"] = vi.fn(() => new Promise(() => undefined));
			return chain;
		});
		rerender(
			<PropertyExpensesCard
				propertyId={OTHER_PROPERTY}
				propertyName="Birch Hall"
				propertyStatus="active"
			/>,
		);

		expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
		expect(screen.queryByText("December mortgage")).toBeNull();
		expect(screen.queryByRole("list")).toBeNull();
	});

	it("says when the property has no expenses", async () => {
		serve({ data: [], count: 0 });
		renderCard();
		const message = await screen.findByText(
			"No expenses recorded for this property yet.",
		);
		// The list empty state is the Empty primitive (CLAUDE.md), not a bare <p>.
		expect(message.closest('[data-slot="empty"]')).not.toBeNull();
		expect(screen.queryByRole("list")).toBeNull();
	});

	it("says the expenses could not load and retries on Try again", async () => {
		const user = userEvent.setup();
		serve({
			data: null,
			error: { code: "PGRST301", message: "boom", details: null, hint: null },
		});
		renderCard();

		expect(
			await screen.findByText("Couldn't load expenses."),
		).toBeInTheDocument();
		expect(screen.queryByText("boom")).toBeNull();
		const calls = mocks.from.mock.calls.length;

		serve({ data: EXPENSES, count: 2 });
		await user.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByRole("list")).toBeInTheDocument();
		expect(mocks.from.mock.calls.length).toBeGreaterThan(calls);
	});
});

describe("PropertyExpensesCard, a failed refetch", () => {
	// 66.4-22 review cycle 12: TanStack keeps the loaded rows when a refetch
	// fails; the card keeps showing them.
	it("keeps the loaded rows instead of the error", async () => {
		const { Wrapper, queryClient } = createTestWrapper();
		rtlRender(
			<PropertyExpensesCard
				propertyId={PROPERTY}
				propertyName="Maple Court"
				propertyStatus="active"
			/>,
			{ wrapper: Wrapper },
		);
		expect(await screen.findByRole("list")).toBeInTheDocument();

		serve({
			data: null,
			error: { code: "PGRST301", message: "boom", details: null, hint: null },
		});
		await act(() => queryClient.refetchQueries());

		expect(
			queryClient
				.getQueryCache()
				.getAll()
				.map((query) => query.state.status),
		).toContain("error");
		// TanStack notifies its observers on a timer: let the card render it.
		await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
		expect(screen.getByRole("list")).toBeInTheDocument();
		expect(screen.queryByText("Couldn't load expenses.")).toBeNull();
	});
});

describe("PropertyExpensesCard, rows", () => {
	it("lists each expense with its details and amount", async () => {
		renderCard();
		const items = within(await screen.findByRole("list")).getAllByRole(
			"listitem",
		);
		expect(items).toHaveLength(2);

		const [first, second] = items;
		if (!first || !second) throw new Error("expected two rows");
		expect(first).toHaveTextContent("December mortgage");
		expect(first).toHaveTextContent(
			"Dec 1, 2026 · Mortgage interest · First Bank",
		);
		expect(first).toHaveTextContent("$1,450.00");

		// No description: line 1 falls back to the category label, and with no
		// payee line 2 stops at the category.
		expect(second).toHaveTextContent("HOA fees");
		expect(
			within(second).getByText("Nov 15, 2026 · HOA fees"),
		).toBeInTheDocument();
		expect(second).toHaveTextContent("$210.50");
	});

	it("shows amounts in tabular figures and keeps the row lines tight", async () => {
		renderCard();
		const list = await screen.findByRole("list");
		const amount = within(list).getByText("$1,450.00");
		expect(amount).toHaveClass("tabular-nums", "mb-0", "shrink-0");
		for (const line of list.querySelectorAll("p")) {
			expect(line).toHaveClass("mb-0");
		}
	});
});
