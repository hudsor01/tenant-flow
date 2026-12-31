/**
 * 66.4 D-23, UI-SPEC S2/S3: the one expense dialog every entry point opens.
 *
 * Pins the field order and copy, the Whole property sentinel, the category
 * order, the Repeat block with its owner-day 12-month bound, the receipts an
 * add uploads once it is saved, the edit mode with its inline slot error, and that
 * the dialog toasts nothing itself (the mutation hooks own the toast).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepPreviousData } from "@tanstack/react-query";
import {
	fireEvent,
	render as rtlRender,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { expenseRecurrenceQueries } from "#hooks/api/query-keys/expense-recurrence-keys";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { createTestWrapper, render } from "#test/utils/test-render";
import { ExpenseDialog } from "../expense-dialog";

const PROPERTY_A = "00000000-0000-4000-8000-0000000000a1";
const PROPERTY_B = "00000000-0000-4000-8000-0000000000a2";
const UNIT_A1 = "00000000-0000-4000-8000-0000000000b1";
const UNIT_B1 = "00000000-0000-4000-8000-0000000000b2";
const REQUEST = "00000000-0000-4000-8000-0000000000c1";
const EXPENSE = "00000000-0000-4000-8000-0000000000d1";
const RULE = "00000000-0000-4000-8000-0000000000e1";

const mocks = vi.hoisted(() => ({
	logError: vi.fn(),
	logInfo: vi.fn(),
	createExpense: vi.fn(),
	createSplit: vi.fn(),
	updateExpense: vi.fn(),
	createRecurrence: vi.fn(),
	from: vi.fn(),
	properties: [] as Array<{ id: string; name: string }>,
	units: {} as Record<string, Array<{ id: string; unit_number: string }>>,
	bounds: null as Record<string, unknown> | null,
	rpc: vi.fn(),
	upload: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
}));

vi.mock("#hooks/api/use-expense-mutations", async () => ({
	// The hook's own predicate: the dialog closes on what the hook settles.
	isEditTargetGone: (
		await vi.importActual<typeof import("#hooks/api/use-expense-mutations")>(
			"#hooks/api/use-expense-mutations",
		)
	).isEditTargetGone,
	useCreateExpenseMutation: () => ({ mutateAsync: mocks.createExpense }),
	useCreateExpenseSplitMutation: () => ({ mutateAsync: mocks.createSplit }),
	useUpdateExpenseMutation: () => ({ mutateAsync: mocks.updateExpense }),
	useCreateExpenseRecurrenceMutation: () => ({
		mutateAsync: mocks.createRecurrence,
	}),
}));

// The dialog's catch: an expected inline refusal logs at info (no Sentry
// issue), a genuine failure at error.
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({
		debug: vi.fn(),
		info: mocks.logInfo,
		warn: vi.fn(),
		error: mocks.logError,
	}),
}));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-04",
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: mocks.from,
		rpc: mocks.rpc,
		storage: { from: () => ({ upload: mocks.upload, remove: vi.fn() }) },
	}),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "00000000-0000-4000-8000-0000000000f1" }),
}));

vi.mock("sonner", () => ({
	toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

vi.mock("#components/documents/documents-section", () => ({
	DocumentsSection: (props: {
		entityType: string;
		entityId: string;
		sharedWith?: readonly string[];
		defaultCategory?: string;
		embedded?: boolean;
		title?: string;
	}) => (
		<section
			aria-label={props.title}
			data-entity-type={props.entityType}
			data-entity-id={props.entityId}
			data-shared-with={props.sharedWith?.join()}
			data-default-category={props.defaultCategory}
			data-embedded={String(props.embedded)}
		>
			<button type="button">Upload</button>
		</section>
	),
}));

const DOCUMENT_ROW = {
	id: "00000000-0000-4000-8000-0000000000f2",
	entity_type: "expense",
	entity_id: EXPENSE,
	document_type: "receipt",
	mime_type: "application/pdf",
	file_path: `expense/${EXPENSE}/1-a.pdf`,
	storage_url: `expense/${EXPENSE}/1-a.pdf`,
	file_size: 1,
	title: "a.pdf",
	tags: null,
	description: null,
	owner_user_id: "00000000-0000-4000-8000-0000000000f1",
	created_at: "2026-12-04T10:00:00Z",
};

/**
 * Serves properties.selectOptions and units.byProperty from the fixtures
 * (the entry's rule limits come from `mocks.rpc`).
 */
function serveTables() {
	mocks.from.mockImplementation((table: string) => {
		if (table === "properties") {
			return createQueryChain({
				data: mocks.properties.map((p) => ({
					...p,
					address_line1: "1 Main St",
					city: "Springfield",
					state: "IL",
				})),
			});
		}
		if (table === "documents") {
			return createQueryChain({ data: DOCUMENT_ROW });
		}
		const chain = createQueryChain({ data: [] });
		chain["eq"] = vi.fn((_column: string, propertyId: string) =>
			createQueryChain({ data: mocks.units[propertyId] ?? [] }),
		);
		return chain;
	});
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.properties = [
		{ id: PROPERTY_A, name: "Maple Court" },
		{ id: PROPERTY_B, name: "Oak Terrace" },
	];
	mocks.units = {
		[PROPERTY_A]: [{ id: UNIT_A1, unit_number: "4B" }],
		[PROPERTY_B]: [{ id: UNIT_B1, unit_number: "2" }],
	};
	mocks.bounds = null;
	mocks.rpc.mockImplementation(async () => ({
		data: mocks.bounds,
		error: null,
	}));
	mocks.createExpense.mockResolvedValue(EXPENSE);
	// The update returns the saved row (expenseMutations.update).
	mocks.updateExpense.mockImplementation(async (input: { id: string }) =>
		row({ id: input.id }),
	);
	mocks.createSplit.mockResolvedValue(EXPENSE);
	mocks.createRecurrence.mockResolvedValue(RULE);
	mocks.upload.mockResolvedValue({ data: {}, error: null });
	serveTables();
});

function row(overrides: Partial<ExpenseRow> = {}): ExpenseRow {
	return {
		id: EXPENSE,
		amount: 125.5,
		description: "Gutter cleaning",
		expense_date: "2026-11-20",
		vendor_name: "Ace Gutters",
		property_id: PROPERTY_A,
		unit_id: UNIT_A1,
		maintenance_request_id: null,
		recurrence_id: null,
		split_id: null,
		status: "active",
		created_at: "2026-11-20T10:00:00Z",
		category: "cleaning_maintenance",
		property_name: "Maple Court",
		property_status: "active",
		unit_number: "4B",
		...overrides,
	};
}

async function choose(name: string, option: string) {
	const user = userEvent.setup();
	await user.click(screen.getByRole("combobox", { name }));
	await user.click(await screen.findByRole("option", { name: option }));
}

/** The footer's button labels, in order (the X close button sits outside it). */
function footerButtons(): string[] {
	const footer = document.querySelector('[data-slot="dialog-footer"]');
	return Array.from(footer?.querySelectorAll("button") ?? []).map(
		(button) => button.textContent ?? "",
	);
}

function submitButton(name: string | RegExp) {
	return screen.getByRole("button", { name });
}

describe("ExpenseDialog, standalone", () => {
	function renderStandalone() {
		const onOpenChange = vi.fn();
		const view = render(
			<ExpenseDialog mode="standalone" open onOpenChange={onOpenChange} />,
		);
		return { onOpenChange, ...view };
	}

	it("opens on Add expense with Amount focused and the fields in UI-08 order", async () => {
		renderStandalone();

		expect(
			screen.getByRole("heading", { name: "Add expense" }),
		).toBeInTheDocument();
		expect(
			screen.getByText("Record a cost for one of your rentals."),
		).toBeInTheDocument();
		expect(screen.getByLabelText("Amount")).toHaveFocus();
		expect(screen.getByLabelText("Date")).toHaveValue("2026-12-04");

		const labels = Array.from(document.querySelectorAll("label")).map(
			(label) => label.textContent,
		);
		expect(labels).toEqual([
			"Amount",
			"Date",
			"Receipts (optional)",
			"Property",
			"Unit",
			"Category",
			"Payee (optional)",
			"Description (optional)",
			"Repeat this expense",
		]);
		await screen.findByRole("combobox", { name: "Property" });
	});

	it("keeps Unit at Whole property, disabled until a property is chosen, and resets it on a property change", async () => {
		renderStandalone();
		const unit = screen.getByRole("combobox", { name: "Unit" });
		expect(unit).toBeDisabled();
		expect(unit).toHaveTextContent("Whole property");

		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Maple Court");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Unit" })).toBeEnabled(),
		);
		await choose("Unit", "Unit 4B");
		expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
			"Unit 4B",
		);

		await choose("Property", "Oak Terrace");
		expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
			"Whole property",
		);
	});

	// The app keeps previous data (keepPreviousData) and the unit list is keyed
	// by property: while Oak Terrace's units load, Maple Court's must not be
	// offered (a unit of another property is refused on save).
	it("offers no unit of the previous property while the next one's load", async () => {
		render(<ExpenseDialog mode="standalone" open onOpenChange={vi.fn()} />, {
			queryClientConfig: {
				defaultOptions: {
					queries: { retry: false, placeholderData: keepPreviousData },
				},
			},
		});
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Maple Court");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Unit" })).toBeEnabled(),
		);

		// Oak Terrace's units never arrive: the query stays pending.
		const pending: Record<string, unknown> = new Proxy(
			{},
			{
				get: (_target, prop) =>
					prop === "then" ? () => undefined : () => pending,
			},
		);
		mocks.from.mockImplementation((table: string) => {
			if (table === "properties") {
				return createQueryChain({
					data: mocks.properties.map((p) => ({
						...p,
						address_line1: "1 Main St",
						city: "Springfield",
						state: "IL",
					})),
				});
			}
			return pending;
		});
		await choose("Property", "Oak Terrace");

		expect(screen.getByRole("combobox", { name: "Unit" })).toBeDisabled();
		expect(screen.queryByRole("option", { name: "Unit 4B" })).toBeNull();
	});

	it("preselects the only active property", async () => {
		mocks.properties = [{ id: PROPERTY_A, name: "Maple Court" }];
		renderStandalone();

		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Property" }),
			).toHaveTextContent("Maple Court"),
		);
	});

	it("says so under Property when the properties cannot load", async () => {
		mocks.from.mockImplementation(() =>
			createQueryChain({
				data: null,
				error: { code: "PGRST301", message: "boom", details: null, hint: null },
			}),
		);
		renderStandalone();

		expect(
			await screen.findByText("Couldn't load your properties."),
		).toBeInTheDocument();
	});

	it("lists the 15 categories alphabetically with Other last", async () => {
		const user = userEvent.setup();
		renderStandalone();

		await user.click(screen.getByRole("combobox", { name: "Category" }));
		const options = await screen.findAllByRole("option");
		expect(options.map((option) => option.textContent)).toEqual([
			"Advertising",
			"Cleaning and maintenance",
			"Commissions",
			"HOA fees",
			"Insurance",
			"Legal and professional fees",
			"Management fees",
			"Mortgage interest",
			"Other interest",
			"Property tax",
			"Repairs",
			"Supplies",
			"Travel",
			"Utilities",
			"Other",
		]);
	});

	it("shows the field messages on an empty submit and saves nothing", async () => {
		const user = userEvent.setup();
		renderStandalone();

		await user.click(submitButton("Save expense"));

		await screen.findByText("Enter the amount");
		// "Choose a property" and "Choose a category" are also the Selects'
		// placeholders; the alerts are the FieldErrors.
		expect(
			screen.getAllByRole("alert").map((alert) => alert.textContent),
		).toEqual(["Enter the amount", "Choose a property", "Choose a category"]);
		expect(mocks.createExpense).not.toHaveBeenCalled();
	});

	// 66.4-22 review cycle 30: an add that answers no row is a failure the
	// owner retries, not a record deleted meanwhile: the dialog stays open.
	it("keeps an add open when its insert answers no row", async () => {
		mocks.createExpense.mockRejectedValue({
			code: "PGRST116",
			message: "JSON object requested, multiple (or no) rows returned",
			details: "The result contains 0 rows",
			hint: null,
		});
		const user = userEvent.setup();
		const { onOpenChange } = renderStandalone();

		await user.type(screen.getByLabelText("Amount"), "12.34");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Maple Court");
		await choose("Category", "Utilities");
		await user.click(submitButton("Save expense"));

		await waitFor(() =>
			expect(mocks.logError).toHaveBeenCalledWith(
				"Save expense failed",
				expect.anything(),
			),
		);
		expect(onOpenChange).not.toHaveBeenCalled();
		// The form is still there with what was typed, to save again.
		expect(submitButton("Save expense")).toBeInTheDocument();
		expect(
			screen.getByRole("combobox", { name: "Category" }),
		).toHaveTextContent("Utilities");
	});

	it("saves a whole-property expense and closes, with no second step", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderStandalone();

		await user.type(screen.getByLabelText("Amount"), "12.34");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Maple Court");
		await choose("Category", "Utilities");
		await user.click(submitButton("Save expense"));

		await waitFor(() => expect(mocks.createExpense).toHaveBeenCalledOnce());
		expect(mocks.createExpense).toHaveBeenCalledWith({
			amount: "12.34",
			expense_date: "2026-12-04",
			property_id: PROPERTY_A,
			unit_id: null,
			category: "utilities",
			// The factory stores an empty payee and description as NULL.
			vendor_name: "",
			description: "",
			maintenance_request_id: null,
		});

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.upload).not.toHaveBeenCalled();
	});

	// Fix list P3 UX-12.
	it("refuses a date whose year is outside 1900 to 2100", async () => {
		const user = userEvent.setup();
		renderStandalone();
		await user.click(screen.getByLabelText("Date"));
		fireEvent.change(screen.getByLabelText("Date"), {
			target: { value: "0202-12-04" },
		});
		await user.click(submitButton("Save expense"));
		expect(
			await screen.findByText("Enter a year from 1900 to 2100."),
		).toBeInTheDocument();
		expect(mocks.createExpense).not.toHaveBeenCalled();
	});

	it("shows Saving... with a spinner while the save is pending, never gated on canSubmit", async () => {
		const user = userEvent.setup();
		mocks.createExpense.mockReturnValue(new Promise(() => undefined));
		renderStandalone();

		expect(submitButton("Save expense")).toBeEnabled();
		await user.type(screen.getByLabelText("Amount"), "40");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Maple Court");
		await choose("Category", "Repairs");
		await user.click(submitButton("Save expense"));

		const pending = await screen.findByRole("button", { name: "Saving..." });
		expect(pending).toBeDisabled();
		expect(pending.querySelector(".animate-spin")).not.toBeNull();
	});

	it("starts over when it is closed and opened again", async () => {
		const user = userEvent.setup();
		const onOpenChange = vi.fn();
		const { rerender } = render(
			<ExpenseDialog mode="standalone" open onOpenChange={onOpenChange} />,
		);
		await user.type(screen.getByLabelText("Amount"), "99");

		rerender(
			<ExpenseDialog
				mode="standalone"
				open={false}
				onOpenChange={onOpenChange}
			/>,
		);
		await waitFor(() => expect(screen.queryByLabelText("Amount")).toBeNull());
		rerender(
			<ExpenseDialog mode="standalone" open onOpenChange={onOpenChange} />,
		);

		expect(await screen.findByLabelText("Amount")).toHaveValue(null);
	});
});

describe("ExpenseDialog, receipts in the add form (fix list P3 UX-11)", () => {
	const INPUT = "Receipts (optional)";
	const pdf = (name: string) =>
		new File(["%PDF"], name, { type: "application/pdf" });

	/** A maintenance add, whose only empty required field is the amount. */
	async function openFilled(files: File[]) {
		const user = userEvent.setup({ applyAccept: false });
		const onOpenChange = vi.fn();
		render(
			<ExpenseDialog
				mode="maintenance"
				maintenanceRequestId={REQUEST}
				propertyId={PROPERTY_A}
				unitId={UNIT_A1}
				propertyName="Maple Court"
				unitNumber="4B"
				vendorName={null}
				open
				onOpenChange={onOpenChange}
			/>,
		);
		await user.type(screen.getByLabelText("Amount"), "40");
		if (files.length > 0) {
			await user.upload(screen.getByLabelText(INPUT), files);
		}
		return { user, onOpenChange };
	}

	const uploadedPaths = () => mocks.upload.mock.calls.map((call) => call[0]);

	it("uploads each file under the new expense's id, then closes", async () => {
		const { user, onOpenChange } = await openFilled([
			pdf("a.pdf"),
			pdf("b.pdf"),
		]);
		expect(mocks.upload).not.toHaveBeenCalled();
		await user.click(submitButton("Save expense"));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.createExpense).toHaveBeenCalledOnce();
		expect(uploadedPaths()).toEqual([
			expect.stringMatching(new RegExp(`^expense/${EXPENSE}/\\d+-a\\.pdf$`)),
			expect.stringMatching(new RegExp(`^expense/${EXPENSE}/\\d+-b\\.pdf$`)),
		]);
		// "Expense saved" is the save's own toast; the files add no second.
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	it("retries only the file that failed and never adds the expense again", async () => {
		mocks.upload
			.mockResolvedValueOnce({ data: {}, error: null })
			.mockResolvedValueOnce({ data: null, error: { message: "down" } })
			.mockResolvedValueOnce({ data: null, error: { message: "down" } });
		const { user, onOpenChange } = await openFilled([
			pdf("a.pdf"),
			pdf("b.pdf"),
		]);
		await user.click(submitButton("Save expense"));

		expect(
			await screen.findByRole("heading", { name: "Receipts not uploaded" }),
		).toBeInTheDocument();
		const failed = screen.getByRole("alert");
		expect(failed).toHaveTextContent("b.pdf");
		expect(failed).toHaveTextContent(
			"We couldn't save that file. Please try again.",
		);
		expect(failed).not.toHaveTextContent("a.pdf");
		// The form is gone: nothing here can save the expense again.
		expect(screen.queryByLabelText("Amount")).toBeNull();
		expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull();
		const retry = screen.getByRole("button", { name: "Try again" });
		expect(retry).toHaveFocus();
		expect(onOpenChange).not.toHaveBeenCalled();

		await user.click(retry);
		await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(3));
		await user.click(await screen.findByRole("button", { name: "Try again" }));
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));

		expect(mocks.createExpense).toHaveBeenCalledOnce();
		expect(uploadedPaths().slice(2)).toEqual([
			expect.stringMatching(/-b\.pdf$/),
			expect.stringMatching(/-b\.pdf$/),
		]);
		expect(mocks.toastSuccess).toHaveBeenCalledExactlyOnceWith(
			"Uploaded 1 file",
		);
	});

	it("offers receipts from a property's page too", () => {
		render(
			<ExpenseDialog
				mode="property"
				propertyId={PROPERTY_A}
				propertyName="Maple Court"
				propertyStatus="active"
				open
				onOpenChange={vi.fn()}
			/>,
		);
		expect(screen.getByLabelText(INPUT)).toBeInTheDocument();
	});

	it("closes on Done without another upload", async () => {
		mocks.upload.mockResolvedValue({ data: null, error: { message: "down" } });
		const { user, onOpenChange } = await openFilled([pdf("a.pdf")]);
		await user.click(submitButton("Save expense"));
		await user.click(await screen.findByRole("button", { name: "Done" }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(mocks.upload).toHaveBeenCalledOnce();
	});

	it("names the storage limit when the plan refuses a file", async () => {
		mocks.upload.mockResolvedValue({
			data: null,
			error: { message: "database error, code: PLIM1", code: "PLIM1" },
		});
		const consoleError = expectConsole("error");
		const { user } = await openFilled([pdf("a.pdf")]);
		await user.click(submitButton("Save expense"));

		expect(await screen.findByRole("alert")).toHaveTextContent(
			"This file would go over your plan's storage limit.",
		);
		expect(consoleError).toHaveBeenCalledOnce();
	});

	it("can't be closed while the receipts upload", async () => {
		let finish: (value: { data: object; error: null }) => void = () => {};
		mocks.upload.mockReturnValue(
			new Promise((resolve) => {
				finish = resolve;
			}),
		);
		const { user, onOpenChange } = await openFilled([pdf("a.pdf")]);
		await user.click(submitButton("Save expense"));
		expect(
			await screen.findByRole("button", { name: "Uploading receipts..." }),
		).toBeDisabled();

		await user.keyboard("{Escape}");
		await user.click(screen.getByRole("button", { name: "Close" }));
		expect(onOpenChange).not.toHaveBeenCalled();

		finish({ data: {}, error: null });
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	it("keeps the form and the files when the expense isn't saved", async () => {
		mocks.createExpense.mockRejectedValueOnce(new Error("no"));
		const { user, onOpenChange } = await openFilled([pdf("a.pdf")]);
		await user.click(submitButton("Save expense"));

		await waitFor(() => expect(mocks.logError).toHaveBeenCalled());
		expect(mocks.upload).not.toHaveBeenCalled();
		expect(screen.getByText("a.pdf")).toBeInTheDocument();
		// And it can be closed again.
		await user.keyboard("{Escape}");
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("refuses a wrong type and a file over 10 MB, and keeps the rest", async () => {
		const big = pdf("big.pdf");
		Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
		const heic = new File(["x"], "photo.heic", { type: "image/heic" });
		await openFilled([pdf("a.pdf"), heic, big]);

		const refused = screen.getByRole("alert");
		expect(refused).toHaveTextContent("photo.heic");
		expect(refused).toHaveTextContent("big.pdf");
		expect(
			Array.from(
				screen
					.getByRole("list", { name: "Chosen receipts" })
					.querySelectorAll("li"),
			).map((item) => item.textContent),
		).toEqual(["a.pdf"]);
	});

	it("adds a second pick, skips a repeated file, and removes one", async () => {
		const a = pdf("a.pdf");
		const { user } = await openFilled([a]);
		await user.upload(screen.getByLabelText(INPUT), [a, pdf("b.pdf")]);
		expect(screen.getAllByRole("button", { name: /^Remove / })).toHaveLength(2);

		await user.click(screen.getByRole("button", { name: "Remove a.pdf" }));
		expect(screen.queryByText("a.pdf")).toBeNull();
		expect(screen.getByRole("button", { name: "Choose files" })).toHaveFocus();
	});

	it("hides the picker while Repeat is on, and says the chosen files won't go", async () => {
		const user = userEvent.setup();
		render(<ExpenseDialog mode="standalone" open onOpenChange={vi.fn()} />);
		await user.upload(screen.getByLabelText(INPUT), pdf("a.pdf"));
		const repeat = screen.getByRole("switch", { name: "Repeat this expense" });

		await user.click(repeat);
		expect(screen.queryByLabelText(INPUT)).toBeNull();
		expect(
			screen.getByText(/won't be saved with a recurring expense/),
		).toBeInTheDocument();

		await user.click(repeat);
		expect(screen.getByLabelText(INPUT)).toBeInTheDocument();
		expect(screen.getByText("a.pdf")).toBeInTheDocument();
	});

	it("is not in the edit form, which has its Receipts section", () => {
		render(
			<ExpenseDialog mode="edit" expense={row()} open onOpenChange={vi.fn()} />,
		);
		expect(screen.queryByLabelText(INPUT)).toBeNull();
		expect(
			screen.getByRole("region", { name: "Receipts" }),
		).toBeInTheDocument();
	});
});

describe("ExpenseDialog, Repeat", () => {
	async function renderWithRepeat() {
		const user = userEvent.setup();
		const onOpenChange = vi.fn();
		render(
			<ExpenseDialog
				mode="property"
				propertyId={PROPERTY_A}
				propertyName="Maple Court"
				propertyStatus="active"
				open
				onOpenChange={onOpenChange}
			/>,
		);
		await user.click(
			screen.getByRole("switch", { name: "Repeat this expense" }),
		);
		return { user, onOpenChange };
	}

	// 66.4-22 review cycle 3: create_expense_recurrence refuses a rule on a
	// soft-deleted property, so its page's dialog names it "(deleted)" and
	// offers no Repeat; a single cost is still recorded on it.
	it("offers no Repeat on a soft-deleted property and names it deleted", async () => {
		render(
			<ExpenseDialog
				mode="property"
				propertyId={PROPERTY_A}
				propertyName="Maple Court"
				propertyStatus="inactive"
				open
				onOpenChange={vi.fn()}
			/>,
		);
		expect(
			await screen.findByText("Record a cost for Maple Court (deleted)."),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("switch", { name: "Repeat this expense" }),
		).toBeNull();
		expect(
			screen.getByRole("button", { name: "Save expense" }),
		).toBeInTheDocument();
	});

	it("relabels Date to First date and reveals Repeats (Monthly) and Last date", async () => {
		await renderWithRepeat();

		expect(screen.getByLabelText("First date")).toBeInTheDocument();
		expect(screen.queryByLabelText("Date")).toBeNull();
		expect(screen.getByRole("combobox", { name: "Repeats" })).toHaveTextContent(
			"Monthly",
		);
		expect(screen.getByLabelText("Last date (optional)")).toHaveValue("");
		expect(
			screen.getByRole("button", { name: "Save recurring expense" }),
		).toBeInTheDocument();
	});

	it("refuses a first date more than 12 months before the owner's day", async () => {
		await renderWithRepeat();

		fireEvent.change(screen.getByLabelText("First date"), {
			target: { value: "2025-12-03" },
		});
		expect(
			await screen.findByText("The first date can be at most 12 months ago."),
		).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("First date"), {
			target: { value: "2025-12-04" },
		});
		await waitFor(() =>
			expect(
				screen.queryByText("The first date can be at most 12 months ago."),
			).toBeNull(),
		);
	});

	it("explains a past first date and a day past the 28th", async () => {
		await renderWithRepeat();

		fireEvent.change(screen.getByLabelText("First date"), {
			target: { value: "2026-10-31" },
		});
		expect(
			await screen.findByText(
				/Entries from this date up to today are added now\./,
			),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				/In shorter months, the entry falls on the month's last day\./,
			),
		).toBeInTheDocument();

		fireEvent.change(screen.getByLabelText("First date"), {
			target: { value: "2026-12-10" },
		});
		await waitFor(() =>
			expect(screen.queryByText(/Entries from this date/)).toBeNull(),
		);
		expect(screen.queryByText(/In shorter months/)).toBeNull();
	});

	// 66.4-22 review cycle 29: a last date before today bounds what a past
	// first date adds now (create_expense_recurrence: least(today, end_date)).
	it("says a past first date adds entries through an earlier last date", async () => {
		await renderWithRepeat();
		fireEvent.change(screen.getByLabelText("First date"), {
			target: { value: "2026-10-01" },
		});
		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-11-01" },
		});
		expect(
			await screen.findByText(
				/Entries from this date through the last date are added now, and none after it\./,
			),
		).toBeInTheDocument();
		expect(screen.queryByText(/up to today/)).toBeNull();

		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2027-03-01" },
		});
		expect(
			await screen.findByText(
				/Entries from this date up to today are added now\./,
			),
		).toBeInTheDocument();
	});

	// 66.4-22 review cycle 28: the note is for a rule that lands in a month
	// shorter than its day, not for any day past the 28th.
	it("notes a shorter month only when the rule lands in one", async () => {
		await renderWithRepeat();
		const help = (value: string) => {
			fireEvent.change(screen.getByLabelText("First date"), {
				target: { value },
			});
		};

		await choose("Repeats", "Quarterly");
		help("2026-11-29");
		await waitFor(() =>
			expect(screen.getByText(/In shorter months/)).toBeInTheDocument(),
		);
		// Jan, Apr, Jul and Oct all have a 29th.
		help("2027-01-29");
		await waitFor(() =>
			expect(screen.queryByText(/In shorter months/)).toBeNull(),
		);

		await choose("Repeats", "Yearly");
		help("2027-01-31");
		await waitFor(() =>
			expect(screen.queryByText(/In shorter months|February 28/)).toBeNull(),
		);
		help("2028-02-29");
		await waitFor(() =>
			expect(
				screen.getByText(
					/In years without February 29, the entry falls on February 28\./,
				),
			).toBeInTheDocument(),
		);
	});

	// 66.4-22 review cycle 30: real months (February 2028 has a 29th) and
	// only the entries through the last date.
	it("counts leap years and stops at the last date", async () => {
		await renderWithRepeat();
		const set = (label: string, value: string) => {
			fireEvent.change(screen.getByLabelText(label), { target: { value } });
		};

		set("First date", "2028-01-29");
		await waitFor(() =>
			expect(screen.getByText(/In shorter months/)).toBeInTheDocument(),
		);
		// Every month of 2028 has a 29th.
		set("Last date (optional)", "2028-12-31");
		await waitFor(() =>
			expect(screen.queryByText(/In shorter months/)).toBeNull(),
		);
		// February 2029 has none.
		set("Last date (optional)", "2029-03-31");
		await waitFor(() =>
			expect(screen.getByText(/In shorter months/)).toBeInTheDocument(),
		);
		// One entry, on its own day.
		set("First date", "2028-01-31");
		set("Last date (optional)", "2028-01-31");
		await waitFor(() =>
			expect(screen.queryByText(/In shorter months/)).toBeNull(),
		);
	});

	it("saves the rule with the owner's day and closes", async () => {
		const { user, onOpenChange } = await renderWithRepeat();

		await user.type(screen.getByLabelText("Amount"), "1450");
		await choose("Category", "Mortgage interest");
		await choose("Repeats", "Quarterly");
		await user.click(
			screen.getByRole("button", { name: "Save recurring expense" }),
		);

		await waitFor(() => expect(mocks.createRecurrence).toHaveBeenCalledOnce());
		expect(mocks.createRecurrence).toHaveBeenCalledWith({
			amount: "1450",
			expense_date: "2026-12-04",
			property_id: PROPERTY_A,
			unit_id: null,
			category: "mortgage_interest",
			vendor_name: "",
			description: "",
			frequency: "quarterly",
			end_date: "",
			today: "2026-12-04",
		});
		expect(mocks.createExpense).not.toHaveBeenCalled();
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	it("puts the server's 12-month refusal on the first date", async () => {
		mocks.createRecurrence.mockRejectedValue({
			code: "22023",
			message: "reworded: the dialog reads the hint, not these words",
			hint: "expense_recurrence_first_date_cap",
		});
		const { user, onOpenChange } = await renderWithRepeat();

		await user.type(screen.getByLabelText("Amount"), "80");
		await choose("Category", "Insurance");
		await user.click(
			screen.getByRole("button", { name: "Save recurring expense" }),
		);

		expect(
			await screen.findByText("The first date can be at most 12 months ago."),
		).toBeInTheDocument();
		expect(onOpenChange).not.toHaveBeenCalled();
		// 66.4-22 review cycle 3: an expected refusal opens no Sentry issue.
		expect(mocks.logError).not.toHaveBeenCalled();
		expect(mocks.logInfo).toHaveBeenCalledWith(
			"Save expense refused on its date",
			{ reason: "first_date_cap" },
		);
	});

	// 66.4-22 review cycle 12: a refusal held on the date stops TanStack's
	// handleSubmit before onSubmit, so turning Repeat off must drop it.
	it("drops the first date's refusal when Repeat is turned off, and saves the one-off", async () => {
		mocks.createRecurrence.mockRejectedValue({
			code: "22023",
			message: "reworded: the dialog reads the hint, not these words",
			hint: "expense_recurrence_first_date_cap",
		});
		const { user } = await renderWithRepeat();
		await user.type(screen.getByLabelText("Amount"), "80");
		await choose("Category", "Insurance");
		await user.click(
			screen.getByRole("button", { name: "Save recurring expense" }),
		);
		expect(
			await screen.findByText("The first date can be at most 12 months ago."),
		).toBeInTheDocument();

		await user.click(
			screen.getByRole("switch", { name: "Repeat this expense" }),
		);

		expect(
			screen.queryByText("The first date can be at most 12 months ago."),
		).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Save expense" }));
		await waitFor(() => expect(mocks.createExpense).toHaveBeenCalledTimes(1));
	});

	it("logs a genuine save failure at error", async () => {
		mocks.createRecurrence.mockRejectedValue(new Error("network down"));
		const { user, onOpenChange } = await renderWithRepeat();

		await user.type(screen.getByLabelText("Amount"), "80");
		await choose("Category", "Insurance");
		await user.click(
			screen.getByRole("button", { name: "Save recurring expense" }),
		);

		await waitFor(() =>
			expect(mocks.logError).toHaveBeenCalledWith("Save expense failed", {
				error: "network down",
			}),
		);
		expect(mocks.logInfo).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});
});

describe("ExpenseDialog, maintenance", () => {
	function renderMaintenance(vendorName: string | null = "Ace Plumbing") {
		render(
			<ExpenseDialog
				mode="maintenance"
				maintenanceRequestId={REQUEST}
				propertyId={PROPERTY_A}
				unitId={UNIT_A1}
				propertyName="Maple Court"
				unitNumber="4B"
				vendorName={vendorName}
				open
				onOpenChange={vi.fn()}
			/>,
		);
	}

	it("locks property and unit from the request and offers no Repeat", () => {
		renderMaintenance();

		expect(
			screen.getByText(
				"Record a cost for this maintenance request at Maple Court, Unit 4B.",
			),
		).toBeInTheDocument();
		expect(screen.queryByRole("combobox", { name: "Property" })).toBeNull();
		expect(screen.queryByRole("combobox", { name: "Unit" })).toBeNull();
		expect(screen.queryByRole("switch")).toBeNull();
		expect(screen.getByLabelText("Amount")).toHaveFocus();
	});

	it("defaults the category to Repairs and the payee to the vendor, both editable", async () => {
		const user = userEvent.setup();
		renderMaintenance();

		expect(
			screen.getByRole("combobox", { name: "Category" }),
		).toHaveTextContent("Repairs");
		const payee = screen.getByLabelText("Payee (optional)");
		expect(payee).toHaveValue("Ace Plumbing");

		await user.clear(payee);
		await user.type(payee, "Ace Plumbing and Drain");
		await choose("Category", "Supplies");
		await user.type(screen.getByLabelText("Amount"), "40.5");
		await user.click(screen.getByRole("button", { name: "Save expense" }));

		await waitFor(() => expect(mocks.createExpense).toHaveBeenCalledOnce());
		expect(mocks.createExpense).toHaveBeenCalledWith({
			amount: "40.5",
			expense_date: "2026-12-04",
			property_id: PROPERTY_A,
			unit_id: UNIT_A1,
			category: "supplies",
			vendor_name: "Ace Plumbing and Drain",
			description: "",
			maintenance_request_id: REQUEST,
		});
	});

	it("leaves the payee empty when no vendor is assigned", () => {
		renderMaintenance(null);
		expect(screen.getByLabelText("Payee (optional)")).toHaveValue("");
	});
});

describe("ExpenseDialog, edit", () => {
	function renderEdit(expense: ExpenseRow) {
		const onOpenChange = vi.fn();
		render(
			<ExpenseDialog
				mode="edit"
				expense={expense}
				open
				onOpenChange={onOpenChange}
			/>,
		);
		return { onOpenChange };
	}

	// 66.4-22 review cycle 16: leaving the saved property and coming back
	// cleared the saved unit, and a save made the cost whole-property.
	it("chooses the saved unit again when the saved property is picked again", async () => {
		const user = userEvent.setup();
		renderEdit(row());
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);

		await choose("Property", "Oak Terrace");
		expect(
			screen.getByRole("combobox", { name: "Unit" }),
		).not.toHaveTextContent("Unit 4B");
		await choose("Property", "Maple Court");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
				"Unit 4B",
			),
		);
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() =>
			expect(mocks.updateExpense).toHaveBeenCalledWith(
				expect.objectContaining({ property_id: PROPERTY_A, unit_id: UNIT_A1 }),
			),
		);
	});

	it("prefills the row and shows its receipts under a separator", async () => {
		renderEdit(row());

		expect(
			screen.getByRole("heading", { name: "Edit expense" }),
		).toBeInTheDocument();
		expect(screen.getByText("Maple Court, Unit 4B.")).toBeInTheDocument();
		expect(screen.getByLabelText("Amount")).toHaveValue(125.5);
		expect(screen.getByLabelText("Date")).toHaveValue("2026-11-20");
		expect(screen.getByLabelText("Payee (optional)")).toHaveValue(
			"Ace Gutters",
		);
		expect(screen.getByLabelText("Description (optional)")).toHaveValue(
			"Gutter cleaning",
		);
		expect(
			screen.getByRole("combobox", { name: "Category" }),
		).toHaveTextContent("Cleaning and maintenance");
		expect(screen.queryByRole("switch")).toBeNull();
		expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();

		const receipts = screen.getByRole("region", { name: "Receipts" });
		expect(receipts).toHaveAttribute("data-entity-id", EXPENSE);
		expect(receipts).toHaveAttribute("data-default-category", "receipt");
		expect(receipts.previousElementSibling?.getAttribute("data-slot")).toBe(
			"separator",
		);
		// The receipts sit outside the <form>: their buttons cannot submit it.
		expect(receipts.closest("form")).toBeNull();
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
				"Unit 4B",
			),
		);
	});

	it("notes that a recurring entry's edit applies to this entry only", () => {
		renderEdit(row({ recurrence_id: RULE }));
		expect(
			screen.getByText(
				"This entry came from a recurring expense. Changes apply to this entry only.",
			),
		).toBeInTheDocument();
	});

	// 66.4-22 review finding 8: the database lets an entry move, so an entry
	// of a recurring expense could leave its rule's property. It is locked as
	// a maintenance-linked row is, and saves the rule's property and unit.
	it("keeps a recurring entry's property and unit, and saves without them", async () => {
		const user = userEvent.setup();
		renderEdit(row({ recurrence_id: RULE }));

		expect(
			screen.getByText("From a recurring expense at Maple Court, Unit 4B."),
		).toBeInTheDocument();
		expect(screen.queryByRole("combobox", { name: "Property" })).toBeNull();
		expect(screen.queryByRole("combobox", { name: "Unit" })).toBeNull();

		await user.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
		// 66.4-22 review cycle 2, finding 2: the factory leaves the locked
		// property and unit out of the update.
		expect(mocks.updateExpense).toHaveBeenCalledWith(
			expect.objectContaining({ locationLocked: true }),
		);
	});

	it("keeps a maintenance-linked row's property and unit, and saves without them", async () => {
		const user = userEvent.setup();
		renderEdit(row({ maintenance_request_id: REQUEST }));

		expect(
			screen.getByText(
				"Linked to a maintenance request at Maple Court, Unit 4B.",
			),
		).toBeInTheDocument();
		expect(screen.queryByRole("combobox", { name: "Property" })).toBeNull();
		expect(screen.queryByRole("combobox", { name: "Unit" })).toBeNull();

		await user.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
		expect(mocks.updateExpense).toHaveBeenCalledWith(
			expect.objectContaining({ locationLocked: true }),
		);
	});

	// 66.4-22 review cycle 2, finding 7: named as every report names it.
	it("names a soft-deleted property as deleted and locks the location", async () => {
		const user = userEvent.setup();
		renderEdit(
			row({ property_name: "Old Duplex", property_status: "inactive" }),
		);
		expect(
			screen.getByText("Old Duplex (deleted), Unit 4B."),
		).toBeInTheDocument();
		expect(screen.queryByRole("combobox", { name: "Property" })).toBeNull();
		expect(screen.queryByRole("combobox", { name: "Unit" })).toBeNull();

		await user.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
		expect(mocks.updateExpense).toHaveBeenCalledWith(
			expect.objectContaining({ locationLocked: true }),
		);
	});

	it("names Whole property for a row with no unit", () => {
		renderEdit(row({ unit_id: null, unit_number: null }));
		expect(
			screen.getByText("Maple Court, Whole property."),
		).toBeInTheDocument();
	});

	it("saves every field and closes, with no Close button to press", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderEdit(row());

		expect(footerButtons()).toEqual(["Cancel", "Save changes"]);
		const amount = screen.getByLabelText("Amount");
		await user.clear(amount);
		await user.type(amount, "130");
		expect(onOpenChange).not.toHaveBeenCalled();
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
		expect(mocks.updateExpense).toHaveBeenCalledWith({
			id: EXPENSE,
			amount: "130",
			expense_date: "2026-11-20",
			property_id: PROPERTY_A,
			unit_id: UNIT_A1,
			category: "cleaning_maintenance",
			vendor_name: "Ace Gutters",
			description: "Gutter cleaning",
			locationLocked: false,
		});
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	// 66.4-22 review cycle 15: deleted in another tab, there is nothing to
	// edit; the hook said so in its toast, and the dialog closes. Cycle 20:
	// the hook logs it, once; the dialog only closes.
	it("closes when the expense was deleted meanwhile, reporting no failure", async () => {
		const user = userEvent.setup();
		mocks.updateExpense.mockRejectedValue({
			code: "PGRST116",
			message: "JSON object requested, multiple (or no) rows returned",
			details: "The result contains 0 rows",
			hint: null,
		});
		const { onOpenChange } = renderEdit(row());

		await user.type(screen.getByLabelText("Payee (optional)"), "x");
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.logError).not.toHaveBeenCalled();
		expect(mocks.logInfo).not.toHaveBeenCalled();
	});

	// 66.4-22 review cycle 4: the dialog re-parsed values its validator had
	// passed and returned silently when that parse failed (nothing saved,
	// logged or toasted). The validator is now its one check: the values go
	// to the mutation as typed, whose parse is the write boundary, and a
	// value it refuses is logged here (the hook raises the toast).
	it("hands the values to the mutation as typed and logs its refusal of them at error", async () => {
		const user = userEvent.setup();
		mocks.updateExpense.mockRejectedValue(
			new Error("Keep the payee under 100 characters"),
		);
		const { onOpenChange } = renderEdit(row());

		await user.type(screen.getByLabelText("Payee (optional)"), "  ");
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
		// Untrimmed: the dialog parsed nothing itself; the factory trims.
		expect(mocks.updateExpense).toHaveBeenCalledWith(
			expect.objectContaining({ vendor_name: "Ace Gutters  " }),
		);
		await waitFor(() =>
			expect(mocks.logError).toHaveBeenCalledWith("Save expense failed", {
				error: "Keep the payee under 100 characters",
			}),
		);
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("shows a taken recurring slot on Date, cleared by the next date change", async () => {
		const user = userEvent.setup();
		mocks.updateExpense.mockRejectedValue({
			code: "23505",
			message:
				'duplicate key value violates unique constraint "expenses_recurrence_date_key"',
		});
		renderEdit(row({ recurrence_id: RULE }));

		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(
			await screen.findByText(
				"This recurring expense already has an entry on that date, or had one you deleted. Pick another date.",
			),
		).toBeInTheDocument();
		expect(mocks.logError).not.toHaveBeenCalled();
		expect(mocks.logInfo).toHaveBeenCalledWith(
			"Save expense refused on its date",
			{ reason: "date_taken" },
		);
		fireEvent.change(screen.getByLabelText("Date"), {
			target: { value: "2026-11-21" },
		});
		await waitFor(() =>
			expect(
				screen.queryByText(
					"This recurring expense already has an entry on that date, or had one you deleted. Pick another date.",
				),
			).toBeNull(),
		);
	});
});

/** The entry's rule limits as get_expense_recurrence_bounds returns them. */
const RUNNING_BOUNDS = {
	entry_latest_date: "2026-12-19",
	entry_bound: "next_entry",
	entry_bound_date: "2026-12-20",
	latest_entry_date: "2026-11-20",
};
const STOPPED_BOUNDS = {
	entry_latest_date: "2026-06-30",
	entry_bound: "last_date",
	entry_bound_date: "2026-06-30",
	latest_entry_date: "2026-06-20",
};

// 66.4-22 review cycles 5 and 6 (M8, M9): an entry of a recurring expense
// moved to another date stays before its running rule's next date and on or
// before any rule's last date; the form checks the limit the database hands
// it (get_expense_recurrence_bounds), and the server's refusal lands on Date
// too.
describe("ExpenseDialog, a recurring entry's date bound", () => {
	/** Renders the entry's dialog and waits for its rule's limits to load. */
	async function renderEntry(
		expense: ExpenseRow = row({ recurrence_id: RULE }),
	) {
		const { Wrapper, queryClient } = createTestWrapper();
		rtlRender(
			<ExpenseDialog
				mode="edit"
				expense={expense}
				open
				onOpenChange={vi.fn()}
			/>,
			{ wrapper: Wrapper },
		);
		await waitFor(() =>
			expect(
				queryClient.getQueryState(
					expenseRecurrenceQueries.bounds(RULE).queryKey,
				)?.status,
			).toBe("success"),
		);
	}
	const NEXT =
		"The date must be before Dec 20, 2026, the date of the next entry this recurring expense adds.";
	const LAST =
		"The date must be on or before Jun 30, 2026, the last date of this recurring expense.";

	async function submitDate(date: string) {
		const user = userEvent.setup();
		fireEvent.change(screen.getByLabelText("Date"), {
			target: { value: date },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));
	}

	it("refuses the running rule's next date on Date and saves nothing", async () => {
		mocks.bounds = RUNNING_BOUNDS;
		await renderEntry();

		await submitDate("2026-12-20");

		expect(await screen.findByText(NEXT)).toBeInTheDocument();
		expect(mocks.updateExpense).not.toHaveBeenCalled();
	});

	it("saves the day before the running rule's next date", async () => {
		mocks.bounds = RUNNING_BOUNDS;
		await renderEntry();

		await submitDate("2026-12-19");

		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
		expect(mocks.updateExpense.mock.calls[0]?.[0]).toMatchObject({
			expense_date: "2026-12-19",
		});
	});

	it("refuses a date after a stopped rule's last date", async () => {
		mocks.bounds = STOPPED_BOUNDS;
		await renderEntry();

		await submitDate("2026-07-01");

		expect(await screen.findByText(LAST)).toBeInTheDocument();
		expect(mocks.updateExpense).not.toHaveBeenCalled();
	});

	it("leaves an unchanged date alone, as the trigger does", async () => {
		const user = userEvent.setup();
		mocks.bounds = STOPPED_BOUNDS;
		await renderEntry(row({ recurrence_id: RULE, expense_date: "2026-07-20" }));

		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(mocks.updateExpense).toHaveBeenCalledOnce());
	});

	it.each([
		["the next date", NEXT, "expense_entry_not_before_next_entry:2026-12-20"],
		["the last date", LAST, "expense_entry_after_last_date:2026-06-30"],
	])(
		"shows the server's refusal past %s on Date, logged at info",
		async (_name, message, hint) => {
			mocks.updateExpense.mockRejectedValue({
				code: "22023",
				message: "reworded: the dialog reads the hint, not these words",
				hint,
			});
			await renderEntry();

			await submitDate("2026-12-25");

			expect(await screen.findByText(message)).toBeInTheDocument();
			expect(mocks.logError).not.toHaveBeenCalled();
			expect(mocks.logInfo).toHaveBeenCalledWith(
				"Save expense refused on its date",
				{ reason: "entry_date_bound" },
			);
		},
	);
});

describe("ExpenseDialog source", () => {
	const source = readFileSync(
		join(process.cwd(), "src/components/expenses/expense-dialog.tsx"),
		"utf8",
	);

	it("raises no toast of its own and writes only through the hooks", () => {
		expect(source).not.toMatch(/from "sonner"/);
		expect(source).not.toMatch(/toast\./);
		expect(source).not.toMatch(/createClient/);
		expect(source).toMatch(/useLocalToday\(\)/);
	});
});

describe("ExpenseDialog, a receipt split between properties (phase 77)", () => {
	const PROPERTY_C = "00000000-0000-4000-8000-0000000000a3";
	const OTHER_PART = "00000000-0000-4000-8000-0000000000d2";
	const DELETED_PART = "00000000-0000-4000-8000-0000000000d3";
	const SPLIT = "00000000-0000-4000-8000-0000000000f9";

	async function openSplit({ photo }: { photo?: File } = {}) {
		const user = userEvent.setup();
		const onOpenChange = vi.fn();
		render(
			<ExpenseDialog
				mode="standalone"
				open
				onOpenChange={onOpenChange}
				photo={photo ?? null}
			/>,
		);
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Maple Court");
		await choose("Category", "Supplies");
		await user.type(screen.getByLabelText("Amount"), "300");
		await user.click(
			screen.getByRole("switch", { name: "Split between properties" }),
		);
		return { user, onOpenChange };
	}

	const part = (number: number) =>
		within(screen.getByRole("group", { name: `Part ${number}` }));

	it("starts with the chosen property and the only other one, and says what is left", async () => {
		const { user } = await openSplit();
		expect(
			screen.getByRole("switch", { name: "Split between properties" }),
		).toHaveAccessibleDescription(/^Saves each part as an expense/);
		expect(screen.getByLabelText("Receipt total")).toHaveValue(300);
		expect(
			part(1).getByRole("combobox", { name: "Property" }),
		).toHaveTextContent("Maple Court");
		expect(
			part(2).getByRole("combobox", { name: "Property" }),
		).toHaveTextContent("Oak Terrace");
		expect(screen.getByRole("status")).toHaveTextContent(
			"$300.00 left to split",
		);
		await user.type(part(1).getByLabelText("Amount"), "180");
		expect(screen.getByRole("status")).toHaveTextContent(
			"$120.00 left to split",
		);
		await user.type(part(2).getByLabelText("Amount"), "130");
		expect(screen.getByRole("status")).toHaveTextContent(
			"$10.00 over the total",
		);
	});

	it("saves the parts together, keeps the photo it opened with, and stores it once", async () => {
		const { user, onOpenChange } = await openSplit({
			photo: new File(["x"], "Receipt photo.jpg", { type: "image/jpeg" }),
		});
		await waitFor(() =>
			expect(part(1).getByRole("combobox", { name: "Unit" })).toBeEnabled(),
		);
		await user.click(part(1).getByRole("combobox", { name: "Unit" }));
		await user.click(await screen.findByRole("option", { name: "Unit 4B" }));
		await user.type(part(1).getByLabelText("Amount"), "180.25");
		await user.type(part(2).getByLabelText("Amount"), "119.75");
		expect(screen.getByRole("status")).toHaveTextContent(
			"The parts add up to $300.00",
		);
		await user.click(submitButton("Save expenses"));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.createExpense).not.toHaveBeenCalled();
		expect(mocks.createSplit).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				amount: "300",
				category: "supplies",
				parts: [
					{ property_id: PROPERTY_A, unit_id: UNIT_A1, amount: "180.25" },
					{ property_id: PROPERTY_B, unit_id: null, amount: "119.75" },
				],
			}),
		);
		expect(mocks.upload).toHaveBeenCalledOnce();
		expect(mocks.upload.mock.calls[0]?.[0]).toMatch(
			new RegExp(`^expense/${EXPENSE}/`),
		);
	});

	it("saves nothing while the parts don't add up, and says by how much", async () => {
		const { user } = await openSplit();
		await user.type(part(1).getByLabelText("Amount"), "180");
		await user.type(part(2).getByLabelText("Amount"), "119");
		await user.click(submitButton("Save expenses"));
		expect(
			await screen.findByText(
				"The parts must add up to the total. $1.00 is left to split.",
			),
		).toBeInTheDocument();
		expect(mocks.createSplit).not.toHaveBeenCalled();

		await user.clear(part(2).getByLabelText("Amount"));
		await user.type(part(2).getByLabelText("Amount"), "120");
		await user.click(submitButton("Save expenses"));
		await waitFor(() => expect(mocks.createSplit).toHaveBeenCalledOnce());
	});

	it("splits evenly across the parts it has, and adds and removes one", async () => {
		mocks.properties.push({ id: PROPERTY_C, name: "Pine House" });
		const { user } = await openSplit();
		// Two others could be meant, so neither is assumed.
		expect(
			part(2).getByRole("combobox", { name: "Property" }),
		).toHaveTextContent("Choose a property");
		expect(screen.queryByRole("button", { name: "Remove part 1" })).toBeNull();
		await user.click(screen.getByRole("button", { name: "Add a part" }));
		await user.clear(screen.getByLabelText("Receipt total"));
		await user.type(screen.getByLabelText("Receipt total"), "100");
		await user.click(screen.getByRole("button", { name: "Split evenly" }));
		expect(
			[1, 2, 3].map(
				(number) =>
					part(number).getByLabelText<HTMLInputElement>("Amount").value,
			),
		).toEqual(["33.34", "33.33", "33.33"]);

		await user.click(screen.getByRole("button", { name: "Remove part 1" }));
		expect(screen.queryByRole("group", { name: "Part 3" })).toBeNull();
		expect(part(1).getByLabelText("Amount")).toHaveValue(33.33);
		expect(screen.getByRole("button", { name: "Add a part" })).toHaveFocus();
	});

	it("clears a part's unit when its property changes", async () => {
		const { user } = await openSplit();
		const unit = () => part(1).getByRole("combobox", { name: "Unit" });
		await waitFor(() => expect(unit()).toBeEnabled());
		await user.click(unit());
		await user.click(await screen.findByRole("option", { name: "Unit 4B" }));
		await user.click(part(1).getByRole("combobox", { name: "Property" }));
		await user.click(
			await screen.findByRole("option", { name: "Oak Terrace" }),
		);
		expect(unit()).toHaveTextContent("Whole property");
	});

	it("goes back to one expense on the first part's property when turned off", async () => {
		const { user } = await openSplit();
		await user.click(
			screen.getByRole("switch", { name: "Split between properties" }),
		);
		expect(
			screen.getByRole("combobox", { name: "Property" }),
		).toHaveTextContent("Maple Court");
		await user.click(submitButton("Save expense"));
		await waitFor(() =>
			expect(mocks.createExpense).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ amount: "300", property_id: PROPERTY_A }),
			),
		);
		expect(mocks.createSplit).not.toHaveBeenCalled();
	});

	it("is not offered with one property, and never beside Repeat", async () => {
		const { user } = await openSplit();
		expect(
			screen.queryByRole("switch", { name: "Repeat this expense" }),
		).toBeNull();
		const toggle = () =>
			screen.queryByRole("switch", { name: "Split between properties" });
		await user.click(toggle()!);
		await user.click(
			screen.getByRole("switch", { name: "Repeat this expense" }),
		);
		expect(toggle()).toBeNull();
	});

	it("is not offered to an owner with one property", async () => {
		mocks.properties = mocks.properties.slice(0, 1);
		render(<ExpenseDialog mode="standalone" open onOpenChange={vi.fn()} />);
		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Property" }),
			).toHaveTextContent("Maple Court"),
		);
		expect(
			screen.queryByRole("switch", { name: "Split between properties" }),
		).toBeNull();
	});

	it("says why a photo it opened with was refused", async () => {
		render(
			<ExpenseDialog
				mode="standalone"
				open
				onOpenChange={vi.fn()}
				photo={new File([], "Receipt photo.jpg", { type: "image/jpeg" })}
			/>,
		);
		expect(
			await screen.findByText(/^Receipt photo\.jpg .* empty file$/),
		).toBeInTheDocument();
		expect(screen.queryByRole("list", { name: "Chosen receipts" })).toBeNull();
	});

	describe("editing one part", () => {
		const partRow = (
			id: string,
			amount: number,
			name: string,
			status = "active",
		) => ({
			id,
			amount,
			status,
			properties: { name, status: "active" },
			units: null,
		});

		function openPart(result: { data?: unknown; error?: unknown }) {
			const serve = mocks.from.getMockImplementation();
			mocks.from.mockImplementation((table: string) =>
				table === "expenses" ? createQueryChain(result) : serve?.(table),
			);
			render(
				<ExpenseDialog
					mode="edit"
					expense={row({ split_id: SPLIT })}
					open
					onOpenChange={vi.fn()}
				/>,
			);
		}

		it("names the other parts and the total, and shows the receipt kept under any part", async () => {
			openPart({
				data: [
					partRow(EXPENSE, 125.5, "Maple Court"),
					partRow(OTHER_PART, 74.5, "Oak Terrace"),
					partRow(DELETED_PART, 10, "Pine House", "inactive"),
				],
			});
			expect(
				await screen.findByText(
					"This is one part of a split receipt. Changes apply to this part only. The rest is $74.50 on Oak Terrace. Together: $200.00.",
				),
			).toBeInTheDocument();
			// The receipt may be stored under the deleted part.
			expect(
				await screen.findByRole("region", { name: "Receipts" }),
			).toHaveAttribute("data-shared-with", `${OTHER_PART},${DELETED_PART}`);
		});

		it("says the other parts were deleted", async () => {
			openPart({
				data: [
					partRow(EXPENSE, 125.5, "Maple Court"),
					partRow(OTHER_PART, 74.5, "Oak Terrace", "inactive"),
				],
			});
			expect(
				await screen.findByText(/The other parts were deleted\.$/),
			).toBeInTheDocument();
		});

		it("says so when the other parts can't be read, instead of showing no receipt", async () => {
			expectConsole("error");
			openPart({ data: null, error: { message: "down", code: "XX000" } });
			expect(
				await screen.findByText(
					/^Couldn't load the receipts saved with the other parts\./,
				),
			).toBeInTheDocument();
		});
	});
});
