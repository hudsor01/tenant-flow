import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "#components/ui/tooltip";
import { mutationKeys } from "#hooks/api/mutation-keys";
import { expectAvailable, expectUnavailable } from "#test/utils/availability";
import { computeListCascade } from "#test/utils/base-rule-cascade";
import { expectConsole } from "#test/utils/expect-console";
import { CategoriesSettings } from "../categories-settings";

const mockUseDocumentCategories = vi.fn();
const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();

const mockCreate = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();
const mockReorder = vi.fn();

vi.mock("#hooks/api/use-document-categories", () => ({
	useDocumentCategories: () => mockUseDocumentCategories(),
}));

vi.mock("sonner", () => ({
	toast: {
		success: (...args: unknown[]) => mockToastSuccess(...args),
		error: (...args: unknown[]) => mockToastError(...args),
		warning: vi.fn(),
		info: vi.fn(),
	},
}));

function mutationKeyMatches(
	actual: readonly unknown[] | undefined,
	expected: readonly unknown[],
): boolean {
	if (!actual) return false;
	if (actual.length !== expected.length) return false;
	return actual.every((v, i) => v === expected[i]);
}

// Capture the reorder mutation's onMutate/onError handlers so a unit
// test can drive them directly to exercise the snapshot-rollback path
// (cycle-1 M-7). Cycle-3 M-2: onMutate now takes an `input` arg.
const reorderHooks: {
	onMutate?: (input: unknown) => Promise<unknown>;
	onError?: (err: Error, vars: unknown, ctx: unknown) => void;
} = {};

vi.mock("@tanstack/react-query", async () => {
	const actual = await vi.importActual<typeof import("@tanstack/react-query")>(
		"@tanstack/react-query",
	);
	return {
		...actual,
		useMutation: (opts: {
			mutationKey?: readonly unknown[];
			onMutate?: (input: unknown) => Promise<unknown>;
			onError?: (err: Error, vars: unknown, ctx: unknown) => void;
		}) => {
			const key = opts.mutationKey;
			let mutate: ReturnType<typeof vi.fn> = vi.fn();
			if (mutationKeyMatches(key, mutationKeys.documentCategories.create)) {
				mutate = mockCreate;
			} else if (
				mutationKeyMatches(key, mutationKeys.documentCategories.update)
			) {
				mutate = mockUpdate;
			} else if (
				mutationKeyMatches(
					key,
					mutationKeys.documentCategories.deleteWithReassign,
				)
			) {
				mutate = mockDelete;
			} else if (
				mutationKeyMatches(key, mutationKeys.documentCategories.reorder)
			) {
				mutate = mockReorder;
				if (opts.onMutate) reorderHooks.onMutate = opts.onMutate;
				if (opts.onError) reorderHooks.onError = opts.onError;
			}
			return {
				mutate,
				mutateAsync: mutate,
				isPending: false,
				isError: false,
				isSuccess: false,
			};
		},
	};
});

const SEVEN_DEFAULTS = [
	{
		id: "cat-1",
		slug: "lease",
		label: "Lease",
		sort_order: 10,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-2",
		slug: "receipt",
		label: "Receipt",
		sort_order: 20,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-3",
		slug: "tax_return",
		label: "Tax return",
		sort_order: 30,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-4",
		slug: "inspection_report",
		label: "Inspection report",
		sort_order: 40,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-5",
		slug: "maintenance_invoice",
		label: "Maintenance invoice",
		sort_order: 50,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-6",
		slug: "insurance",
		label: "Insurance",
		sort_order: 60,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
	{
		id: "cat-7",
		slug: "other",
		label: "Other",
		sort_order: 70,
		is_default: true,
		owner_user_id: "u",
		created_at: "2026-04-26T00:00:00Z",
		updated_at: "2026-04-26T00:00:00Z",
	},
];

const WITH_CUSTOM = [
	...SEVEN_DEFAULTS,
	{
		id: "cat-custom",
		slug: "warranty",
		label: "Warranty",
		sort_order: 100,
		is_default: false,
		owner_user_id: "u",
		created_at: "2026-04-27T00:00:00Z",
		updated_at: "2026-04-27T00:00:00Z",
	},
];

function renderSettings(): ReturnType<typeof render> & {
	queryClient: QueryClient;
} {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	const ui: ReactElement = (
		<QueryClientProvider client={queryClient}>
			<CategoriesSettings />
		</QueryClientProvider>
	);
	const result = render(ui, { wrapper: TooltipProvider });
	return { ...result, queryClient };
}

describe("CategoriesSettings", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseDocumentCategories.mockReturnValue({
			categories: SEVEN_DEFAULTS,
			isLoading: false,
			isError: false,
		});
	});

	it("renders skeletons while categories are loading", () => {
		mockUseDocumentCategories.mockReturnValue({
			categories: [],
			isLoading: true,
			isError: false,
		});
		renderSettings();
		// Skeletons render with role="status" or class fragment; title still renders.
		expect(screen.getByText(/document categories/i)).toBeInTheDocument();
	});

	it("renders every category as a row by its name, never its stored key", () => {
		mockUseDocumentCategories.mockReturnValue({
			categories: WITH_CUSTOM,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		expect(screen.getByText("Lease")).toBeInTheDocument();
		expect(screen.getByText("Other")).toBeInTheDocument();
		expect(screen.getByText("Warranty")).toBeInTheDocument();
		// Custom category does NOT show the Default badge.
		const warrantyRow = screen.getByText("Warranty").closest("li");
		expect(warrantyRow).toBeTruthy();
		expect(warrantyRow!.textContent).not.toMatch(/Default/);
		// The stored keys (tax_return, inspection_report, ...) are internal.
		const list = screen.getByRole("list", { name: "Document categories" });
		expect(list.textContent).not.toMatch(/_/);
		expect(screen.queryByText("tax_return")).not.toBeInTheDocument();
	});

	// globals.css' `ul, ol { margin: 1rem 0; padding-left: 1.5rem }` cost
	// each row 24px of its width (the label and slug got none at 320px) and
	// put 16px above and below the list (66.2-39 fix round 3, part 7).
	it("defeats the base list rules, so each row takes the list's width", () => {
		renderSettings();
		const list = screen.getByRole("list", { name: "Document categories" });
		const { neutralized, baseline } = computeListCascade(list);
		expect(baseline).toMatchObject({
			paddingLeft: "24px",
			marginTop: "16px",
			marginBottom: "16px",
			firstChildMarginBottom: "4px",
		});
		expect(neutralized).toEqual({
			paddingLeft: "0px",
			marginTop: "0px",
			marginBottom: "0px",
			firstChildTag: "li",
			firstChildMarginBottom: "0px",
		});
	});

	it("renders each default delete as one aria-disabled, named button", () => {
		mockUseDocumentCategories.mockReturnValue({
			categories: SEVEN_DEFAULTS,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		// Each default row's delete control is ONE focusable, named button:
		// aria-disabled (so it keeps its tab stop and the tooltip opens on focus),
		// never `disabled`, and never wrapped in an unnamed tabIndex span.
		for (const category of SEVEN_DEFAULTS) {
			const button = screen.getByRole("button", {
				name: `Delete ${category.label}`,
			});
			expectUnavailable(button);
			// Inside the row's actions group, itself a child of the row: no
			// wrapper element between the group and the button.
			const group = button.parentElement;
			expect(group?.tagName).toBe("DIV");
			expect(group?.parentElement?.tagName).toBe("LI");
			expect(group?.querySelectorAll("button")).toHaveLength(2);
		}
		expect(document.querySelectorAll("li span[tabindex]")).toHaveLength(0);
	});

	it("explains a default category's delete on focus and deletes nothing", async () => {
		mockUseDocumentCategories.mockReturnValue({
			categories: SEVEN_DEFAULTS,
			isLoading: false,
			isError: false,
		});
		const user = userEvent.setup();
		renderSettings();
		const first = SEVEN_DEFAULTS[0];
		if (first === undefined) {
			throw new Error("no default categories");
		}
		const button = screen.getByRole("button", {
			name: `Delete ${first.label}`,
		});

		await act(async () => {
			button.focus();
		});
		expect(await screen.findByRole("tooltip")).toHaveTextContent(
			"Default categories can’t be deleted.",
		);
		await user.click(button);
		expect(mockDelete).not.toHaveBeenCalled();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	// A custom category's delete is available, not aria-disabled as a default
	// one's is (`toBeEnabled()` read only the native state), and opens the
	// confirmation.
	it("enables the delete button on custom categories", async () => {
		const user = userEvent.setup();
		mockUseDocumentCategories.mockReturnValue({
			categories: WITH_CUSTOM,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		const button = screen.getByRole("button", { name: /delete warranty/i });
		expectAvailable(button);
		await user.click(button);
		expect(
			await screen.findByRole("dialog", {
				name: "Delete category \u201cWarranty\u201d?",
			}),
		).toBeInTheDocument();
	});

	it("creates a category from its name alone, deriving a hidden key", async () => {
		const user = userEvent.setup();
		renderSettings();
		await user.click(screen.getByRole("button", { name: /add category/i }));
		const nameInput = await screen.findByLabelText("Name");
		await user.type(nameInput, "Home Office");
		expect(screen.queryByLabelText(/slug/i)).not.toBeInTheDocument();
		expect(screen.getByRole("dialog").textContent).not.toMatch(/slug/i);
		await user.click(screen.getByRole("button", { name: /^create$/i }));
		expect(mockCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				slug: "home_office",
				label: "Home Office",
			}),
		);
	});

	it("refuses a name another category already has", async () => {
		const user = userEvent.setup();
		renderSettings();
		await user.click(screen.getByRole("button", { name: /add category/i }));
		const nameInput = await screen.findByLabelText("Name");
		await user.type(nameInput, " tax RETURN ");
		expect(
			screen.getByText("A category with this name already exists."),
		).toBeInTheDocument();
		expect(nameInput).toHaveAttribute("aria-invalid", "true");
		expect(screen.getByRole("button", { name: /^create$/i })).toBeDisabled();
	});

	it("gives a new name whose key is taken the first free suffix", async () => {
		const user = userEvent.setup();
		renderSettings();
		await user.click(screen.getByRole("button", { name: /add category/i }));
		await user.type(await screen.findByLabelText("Name"), "Tax-return");
		await user.click(screen.getByRole("button", { name: /^create$/i }));
		expect(mockCreate).toHaveBeenCalledWith(
			expect.objectContaining({ slug: "tax_return_2", label: "Tax-return" }),
		);
	});

	it("keys a name with no ASCII letters or digits as category", async () => {
		const user = userEvent.setup();
		renderSettings();
		await user.click(screen.getByRole("button", { name: /add category/i }));
		await user.type(await screen.findByLabelText("Name"), "\u4fdd\u8a3c");
		await user.click(screen.getByRole("button", { name: /^create$/i }));
		expect(mockCreate).toHaveBeenCalledWith(
			expect.objectContaining({ slug: "category" }),
		);
	});

	it("opens the rename dialog and submits the new label", async () => {
		const user = userEvent.setup();
		mockUseDocumentCategories.mockReturnValue({
			categories: WITH_CUSTOM,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		await user.click(screen.getByRole("button", { name: /rename warranty/i }));
		const labelInput = await screen.findByLabelText("Name");
		await user.clear(labelInput);
		await user.type(labelInput, "Home Warranty");
		await user.click(screen.getByRole("button", { name: /^save$/i }));
		expect(mockUpdate).toHaveBeenCalledWith({
			id: "cat-custom",
			label: "Home Warranty",
		});
	});

	it("opens delete confirmation with reassignment Select and submits both ids", async () => {
		const user = userEvent.setup();
		mockUseDocumentCategories.mockReturnValue({
			categories: WITH_CUSTOM,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		await user.click(screen.getByRole("button", { name: /delete warranty/i }));
		// Default reassignment target should be 'other' (the canonical fallback).
		// The button is enabled because the default is pre-filled.
		const submitBtn = await screen.findByRole("button", {
			name: /delete & reassign/i,
		});
		await user.click(submitBtn);
		expect(mockDelete).toHaveBeenCalledWith({
			from_id: "cat-custom",
			to_id: "cat-7", // 'other' fallback
		});
	});

	it("disables Save in rename dialog when label is unchanged", async () => {
		const user = userEvent.setup();
		mockUseDocumentCategories.mockReturnValue({
			categories: WITH_CUSTOM,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		await user.click(screen.getByRole("button", { name: /rename warranty/i }));
		// Label pre-fills with current value 'Warranty'; Save is disabled until
		// the user changes it.
		const saveBtn = await screen.findByRole("button", { name: /^save$/i });
		expect(saveBtn).toBeDisabled();
	});

	it("disables Create in new-category dialog when label is empty", async () => {
		const user = userEvent.setup();
		renderSettings();
		await user.click(screen.getByRole("button", { name: /add category/i }));
		const createBtn = await screen.findByRole("button", { name: /^create$/i });
		expect(createBtn).toBeDisabled();
	});

	it("Cancel in delete dialog clears the dialog state without firing the mutation", async () => {
		const user = userEvent.setup();
		mockUseDocumentCategories.mockReturnValue({
			categories: WITH_CUSTOM,
			isLoading: false,
			isError: false,
		});
		renderSettings();
		await user.click(screen.getByRole("button", { name: /delete warranty/i }));
		const cancelBtn = await screen.findByRole("button", { name: /^cancel$/i });
		await user.click(cancelBtn);
		await waitFor(() => {
			expect(screen.queryByText(/Delete "Warranty"/)).not.toBeInTheDocument();
		});
		expect(mockDelete).not.toHaveBeenCalled();
	});

	it("reorder onMutate: skips optimistic write when input.next is omitted (cycle-5 M-4)", async () => {
		// Pure-RPC callers that don't want UI cache updates can omit
		// `next` from the mutation input — `onMutate` should still
		// snapshot but skip the setQueryData write.
		const initial = WITH_CUSTOM;
		mockUseDocumentCategories.mockReturnValue({
			categories: initial,
			isLoading: false,
			isError: false,
		});
		delete reorderHooks.onMutate;
		delete reorderHooks.onError;
		const { queryClient } = renderSettings();
		const listKey = ["documentCategories", "list"] as const;
		queryClient.setQueryData(listKey, initial);

		expect(reorderHooks.onMutate).toBeDefined();
		await reorderHooks.onMutate!({
			orders: [{ id: "cat-custom", sort_order: 1234 }],
			// next omitted intentionally
		});
		// Cache is unchanged — onMutate snapshotted but didn't write.
		expect(queryClient.getQueryData(listKey)).toEqual(initial);
	});

	it("reorder rollback: onError restores the snapshot taken in onMutate (cycle-1 M-7)", async () => {
		const initial = WITH_CUSTOM;
		mockUseDocumentCategories.mockReturnValue({
			categories: initial,
			isLoading: false,
			isError: false,
		});
		// Reset the captured hooks before mounting so we know the values
		// we read after render came from THIS render.
		delete reorderHooks.onMutate;
		delete reorderHooks.onError;
		const { queryClient } = renderSettings();
		const listKey = ["documentCategories", "list"] as const;
		queryClient.setQueryData(listKey, initial);

		// Snapshot phase — onMutate cancels in-flight queries, captures
		// the current cache, and writes the optimistic order from
		// `input.next`. Cycle-3 M-2 moved this write inside onMutate so
		// the snapshot/optimistic ordering is atomic against concurrent
		// refetches.
		expect(reorderHooks.onMutate).toBeDefined();
		const reordered = [...initial].reverse();
		const ctx = await reorderHooks.onMutate!({
			orders: reordered.map((c, i) => ({
				id: c.id,
				sort_order: (i + 1) * 10,
			})),
			next: reordered,
		});
		expect(queryClient.getQueryData(listKey)).toEqual(reordered);

		// Failure path — onError should restore the snapshot. The handler
		// logs the failure in development; claim and assert that log.
		const consoleError = expectConsole("error");
		expect(reorderHooks.onError).toBeDefined();
		reorderHooks.onError!(new Error("rpc failed"), undefined, ctx);
		expect(consoleError).toHaveBeenCalledTimes(1);
		expect(consoleError).toHaveBeenCalledWith(
			"[mutation] Reorder categories failed",
			{ action: "reorder_categories", error: "rpc failed", status: undefined },
		);

		expect(queryClient.getQueryData(listKey)).toEqual(initial);
		expect(mockToastError).toHaveBeenCalledWith(
			expect.stringContaining("rpc failed"),
		);
	});
});
