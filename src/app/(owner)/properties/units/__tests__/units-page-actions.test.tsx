/**
 * The Unit Management list creates, edits and deletes through the shared unit
 * paths (QA 2026-11-28 C-02, D11; C-01).
 *
 * - Add Unit opens /units/new (the route form, intercepted as a modal), not a
 *   dialog of the page's own; the form's own tests pin its fields and Cancel.
 * - A row's Edit Unit opens /units/<id>/edit with ?property= when the row
 *   names its property; View Property links to the property. The old View
 *   Details and read-only "edit" dialogs repeated the row's columns.
 * - The delete confirmation is the page's: Cancel returns focus to the row's
 *   menu, a confirmed delete sends it to the unit list region, which holds the
 *   empty state too, so the last unit's delete keeps it.
 */

import {
	QueryClient,
	QueryClientProvider,
	queryOptions,
} from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UnitListRow } from "#hooks/api/query-keys/unit-keys";

const PROPERTY_ID = "11111111-1111-4111-8111-111111111111";

function unitRow(overrides: Partial<UnitListRow>): UnitListRow {
	return {
		id: "u1",
		property_id: PROPERTY_ID,
		owner_user_id: "o1",
		unit_number: "2B",
		bedrooms: 2,
		bathrooms: 1,
		square_feet: 850,
		rent_amount: 1450,
		rent_currency: "USD",
		rent_period: "monthly",
		status: "available",
		created_at: "2026-01-01T00:00:00Z",
		updated_at: "2026-01-01T00:00:00Z",
		propertyName: "Maple Court",
		...overrides,
	};
}

const { rows, deleteUnit } = vi.hoisted(() => ({
	rows: { current: [] as unknown[] },
	deleteUnit: vi.fn(),
}));

vi.mock("next/dynamic", () => ({
	default: () => () => null,
}));
vi.mock("#hooks/api/query-keys/unit-keys", () => ({
	unitQueries: {
		list: () =>
			queryOptions({
				queryKey: ["test", "units"],
				queryFn: async () => ({
					data: rows.current,
					total: rows.current.length,
				}),
			}),
		stats: () =>
			queryOptions({
				queryKey: ["test", "unit-stats"],
				queryFn: async () => ({
					total: 0,
					occupied: 0,
					vacant: 0,
					maintenance: 0,
					occupancyRate: 0,
				}),
			}),
	},
}));
vi.mock("#hooks/api/use-unit", () => ({
	useDeleteUnitMutation: () => ({ mutateAsync: deleteUnit, isPending: false }),
}));

import UnitsPage from "../page";

function renderPage(list: UnitListRow[]) {
	rows.current = list;
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Infinity } },
	});
	return render(
		createElement(QueryClientProvider, { client }, createElement(UnitsPage)),
	);
}

async function openMenu(
	user: ReturnType<typeof userEvent.setup>,
	unitNumber: string,
) {
	await user.click(
		await screen.findByRole("button", {
			name: `Actions for unit ${unitNumber}`,
		}),
	);
	return screen.findByRole("menu");
}

describe("the Unit Management list's unit actions", () => {
	afterEach(() => {
		vi.clearAllMocks();
	});

	it("opens the unit route to add a unit, from the toolbar and the empty state", async () => {
		const { unmount } = renderPage([unitRow({})]);
		expect(
			await screen.findByRole("link", { name: "Add Unit" }),
		).toHaveAttribute("href", "/units/new");
		unmount();
		renderPage([]);
		expect(await screen.findByText("No units found.")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Add Unit" })).toHaveAttribute(
			"href",
			"/units/new",
		);
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("edits through the unit route with the row's property", async () => {
		const user = userEvent.setup();
		renderPage([unitRow({})]);
		const menu = await openMenu(user, "2B");
		expect(
			within(menu).getByRole("menuitem", { name: "Edit Unit" }),
		).toHaveAttribute("href", `/units/u1/edit?property=${PROPERTY_ID}`);
		expect(
			within(menu).getByRole("menuitem", { name: "View Property" }),
		).toHaveAttribute("href", `/properties/${PROPERTY_ID}`);
		expect(
			within(menu).queryByRole("menuitem", { name: /View Details/ }),
		).toBeNull();
	});

	it("edits without ?property= when the row names no property", async () => {
		const user = userEvent.setup();
		renderPage([unitRow({ propertyName: null })]);
		const menu = await openMenu(user, "2B");
		expect(
			within(menu).getByRole("menuitem", { name: "Edit Unit" }),
		).toHaveAttribute("href", "/units/u1/edit");
		expect(
			within(menu).queryByRole("menuitem", { name: "View Property" }),
		).toBeNull();
	});

	it("returns focus to the row's menu when the delete is cancelled", async () => {
		const user = userEvent.setup();
		renderPage([unitRow({})]);
		const menu = await openMenu(user, "2B");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Delete Unit" }),
		);
		const dialog = await screen.findByRole("alertdialog", {
			name: "Delete unit 2B?",
		});
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(dialog).not.toBeInTheDocument());
		expect(deleteUnit).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("button", { name: "Actions for unit 2B" }),
			),
		);
	});

	it("deletes the unit and sends focus to the unit list", async () => {
		deleteUnit.mockResolvedValue(undefined);
		const user = userEvent.setup();
		renderPage([unitRow({}), unitRow({ id: "u2", unit_number: "3C" })]);
		const menu = await openMenu(user, "2B");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Delete Unit" }),
		);
		const dialog = await screen.findByRole("alertdialog");
		await user.click(within(dialog).getByRole("button", { name: "Delete" }));
		await waitFor(() => expect(dialog).not.toBeInTheDocument());
		expect(deleteUnit).toHaveBeenCalledWith("u1");
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("region", { name: "Unit list" }),
			),
		);
	});

	it("offers no delete for an occupied unit", async () => {
		const user = userEvent.setup();
		renderPage([unitRow({ status: "occupied" })]);
		const menu = await openMenu(user, "2B");
		expect(
			within(menu).getByRole("menuitem", { name: /Delete Unit/ }),
		).toHaveAttribute("data-disabled");
	});
});
