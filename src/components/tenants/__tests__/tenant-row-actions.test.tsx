/**
 * A tenant row's actions sit behind one "more" menu, as the units table's do
 * (QA 2026-11-29 F34: a pencil and a trash icon here, a menu there).
 *
 * - The menu button names the tenant it acts on (A-05, QA 2026-11-28: every
 *   row had an "Edit" and a "Delete" button, so a screen reader's button list
 *   read the same two names once per tenant), and its items say what they do.
 * - The delete confirmation keeps C-01's focus return: Cancel returns focus
 *   to the row's menu button, a confirmed delete sends it to the list region
 *   (the row and its menu leave with the delete). The harness wires the
 *   confirmation as the tenants page does (useDeleteFocusReturn).
 */
import type { VirtualItem } from "@tanstack/react-virtual";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import type { TenantItem } from "#types/sections/tenants";
import { TenantTable } from "../tenant-table";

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

const TENANT: TenantItem = {
	id: "t1",
	fullName: "Jane Doe",
	email: "jane@example.com",
	totalPaid: 0,
};

function TenantsHarness({
	onEdit,
	onDeleted,
}: {
	onEdit: (id: string) => void;
	onDeleted: (id: string) => void;
}) {
	const [tenantToDelete, setTenantToDelete] = useState<string | null>(null);
	const listRegionRef = useRef<HTMLDivElement>(null);
	const deleteFocus = useDeleteFocusReturn(listRegionRef);
	return (
		<>
			<section ref={listRegionRef} tabIndex={-1} aria-label="Tenant list">
				<TenantTable
					tenants={[TENANT]}
					selectedIds={new Set()}
					onSelectChange={() => undefined}
					onSelectAll={() => undefined}
					onDeselectAll={() => undefined}
					onView={() => undefined}
					onEdit={onEdit}
					onDelete={setTenantToDelete}
					onViewLease={() => undefined}
				/>
			</section>
			<AlertDialog
				open={tenantToDelete !== null}
				onOpenChange={(open) => !open && setTenantToDelete(null)}
			>
				<AlertDialogContent {...deleteFocus.contentProps}>
					<AlertDialogTitle>Delete tenant Jane Doe?</AlertDialogTitle>
					<AlertDialogDescription className="mb-0">
						This marks the tenant as inactive.
					</AlertDialogDescription>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => {
							if (!tenantToDelete) return;
							deleteFocus.markConfirmed();
							onDeleted(tenantToDelete);
							setTenantToDelete(null);
						}}
					>
						Delete
					</AlertDialogAction>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

async function openRowMenu(user: ReturnType<typeof userEvent.setup>) {
	await user.click(
		screen.getByRole("button", { name: "Actions for Jane Doe" }),
	);
	return screen.findByRole("menu");
}

describe("a tenant row's actions menu (F34, A-05, C-01)", () => {
	it("is one menu button named for its tenant, with no bare icon buttons", () => {
		render(<TenantsHarness onEdit={vi.fn()} onDeleted={vi.fn()} />);
		expect(
			screen.getByRole("button", { name: "Actions for Jane Doe" }),
		).toBeInTheDocument();
		for (const name of ["Edit", "Delete", "Edit Jane Doe", "Delete Jane Doe"]) {
			expect(screen.queryByRole("button", { name })).toBeNull();
		}
		// The actions column's header names it for assistive tech.
		expect(
			screen.getByRole("columnheader", { name: "Actions" }),
		).toBeInTheDocument();
	});

	it("edits the row's tenant from the menu", async () => {
		const user = userEvent.setup();
		const onEdit = vi.fn();
		render(<TenantsHarness onEdit={onEdit} onDeleted={vi.fn()} />);
		const menu = await openRowMenu(user);
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit tenant" }),
		);
		expect(onEdit).toHaveBeenCalledExactlyOnceWith("t1");
	});

	it("returns focus to the row's menu button when the delete is cancelled", async () => {
		const user = userEvent.setup();
		const onDeleted = vi.fn();
		render(<TenantsHarness onEdit={vi.fn()} onDeleted={onDeleted} />);
		const menu = await openRowMenu(user);
		await user.click(
			within(menu).getByRole("menuitem", { name: "Delete tenant" }),
		);
		const dialog = await screen.findByRole("alertdialog", {
			name: "Delete tenant Jane Doe?",
		});
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(dialog).not.toBeInTheDocument());
		expect(onDeleted).not.toHaveBeenCalled();
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("button", { name: "Actions for Jane Doe" }),
			),
		);
	});

	it("sends focus to the tenant list when the delete is confirmed", async () => {
		const user = userEvent.setup();
		const onDeleted = vi.fn();
		render(<TenantsHarness onEdit={vi.fn()} onDeleted={onDeleted} />);
		const menu = await openRowMenu(user);
		await user.click(
			within(menu).getByRole("menuitem", { name: "Delete tenant" }),
		);
		const dialog = await screen.findByRole("alertdialog");
		await user.click(within(dialog).getByRole("button", { name: "Delete" }));
		await waitFor(() => expect(dialog).not.toBeInTheDocument());
		expect(onDeleted).toHaveBeenCalledExactlyOnceWith("t1");
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("region", { name: "Tenant list" }),
			),
		);
	});
});
