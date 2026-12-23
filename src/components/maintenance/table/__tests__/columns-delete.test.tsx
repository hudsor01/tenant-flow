/**
 * The maintenance table's row Delete (66.4-22 review cycle 2). It deleted the
 * request with its own PostgREST call and refreshed only the maintenance
 * lists, stats and dashboard, while the request's expenses cascade with it.
 * It now deletes through useDeleteMaintenanceRequest, the detail page's hook,
 * which refreshes every expense reader (expense-invalidation.test.tsx). The
 * delete is the request's DELETE alone (66.4-22 review cycle 8): the database
 * drops the request's documents and queues every file, so the client reads no
 * other table and touches no file.
 */

import { QueryClient } from "@tanstack/react-query";
import {
	flexRender,
	getCoreRowModel,
	useReactTable,
} from "@tanstack/react-table";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { maintenanceMutations } from "#hooks/api/query-keys/maintenance-keys";
import type { MaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const mocks = vi.hoisted(() => ({
	mutateAsync: vi.fn(async (_id: string): Promise<void> => undefined),
	toastSuccess: vi.fn(),
	from: vi.fn(),
}));

// No Storage API: a file removal would reject the delete.
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));

vi.mock("#hooks/api/use-maintenance", () => ({
	useDeleteMaintenanceRequest: () => ({
		mutateAsync: mocks.mutateAsync,
		isPending: false,
	}),
}));

vi.mock("sonner", () => ({
	toast: { success: mocks.toastSuccess, error: vi.fn() },
}));

import { columns } from "../columns";

const REQUEST: MaintenanceListRow = {
	id: "00000000-0000-4000-8000-0000000000b1",
	assigned_to: null,
	completed_at: null,
	created_at: "2026-11-01T00:00:00Z",
	description: "The kitchen faucet drips.",
	estimated_cost: null,
	inspection_date: null,
	inspection_findings: null,
	completion_notes: null,
	inspector_id: null,
	owner_user_id: "00000000-0000-4000-8000-0000000000a1",
	priority: "normal",
	requested_by: null,
	scheduled_date: null,
	status: "open",
	tenant_id: "00000000-0000-4000-8000-0000000000c1",
	title: "Leaking faucet",
	unit_id: "00000000-0000-4000-8000-0000000000d1",
	updated_at: null,
	vendor_id: null,
	propertyId: "00000000-0000-4000-8000-0000000000e1",
	propertyName: "Maple Court",
	unitNumber: "4B",
	tenantName: "Ada Park",
	vendorName: null,
};

/** The row's actions cell, rendered as the table renders it. */
function ActionsCell() {
	const table = useReactTable({
		data: [REQUEST],
		columns,
		getCoreRowModel: getCoreRowModel(),
	});
	const cell = table
		.getRowModel()
		.rows[0]?.getVisibleCells()
		.find((c) => c.column.id === "actions");
	return cell
		? flexRender(cell.column.columnDef.cell, cell.getContext())
		: null;
}

describe("the maintenance table's row Delete", () => {
	it("deletes through useDeleteMaintenanceRequest, after the confirmation", async () => {
		const chain = createQueryChain({ data: null, error: null });
		mocks.from.mockReturnValue(chain);
		// The hook's own delete, against this file's client.
		mocks.mutateAsync.mockImplementation(async (id: string) => {
			await maintenanceMutations
				.delete()
				.mutationFn?.(id, { client: new QueryClient(), meta: undefined });
		});
		const user = userEvent.setup();
		render(<ActionsCell />);

		await user.click(screen.getByRole("button", { name: "Delete request" }));
		const dialog = await screen.findByRole("alertdialog");
		expect(
			within(dialog).getByText(
				"This permanently deletes the maintenance request with its expenses, receipts, photos and documents. This can't be undone.",
			),
		).toBeInTheDocument();
		await user.click(within(dialog).getByRole("button", { name: "Delete" }));

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledExactlyOnceWith(REQUEST.id),
		);
		// The hook raises the success toast (its successMessage), as on the
		// detail page: the cell adds none of its own.
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		// The request's DELETE is the only database call the delete made.
		expect(mocks.from.mock.calls).toEqual([["maintenance_requests"]]);
		expect(chain.delete).toHaveBeenCalledTimes(1);
		expect(chain.eq).toHaveBeenCalledExactlyOnceWith("id", REQUEST.id);
	});
});
