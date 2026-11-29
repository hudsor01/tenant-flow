/**
 * A tenant row's icon buttons name the tenant they act on and show their
 * action on hover (QA 2026-11-28, A-05): every row had an "Edit" and a
 * "Delete" button, so a screen reader's button list read the same two names
 * once per tenant. They follow the properties table's row actions.
 */
import type { VirtualItem } from "@tanstack/react-virtual";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "#components/ui/tooltip";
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

describe("a tenant row's icon buttons (A-05)", () => {
	it("name the tenant and act on it", async () => {
		const user = userEvent.setup();
		const onEdit = vi.fn();
		const onDelete = vi.fn();
		render(
			<TooltipProvider>
				<TenantTable
					tenants={[TENANT]}
					selectedIds={new Set()}
					onSelectChange={() => undefined}
					onSelectAll={() => undefined}
					onDeselectAll={() => undefined}
					onView={() => undefined}
					onEdit={onEdit}
					onDelete={onDelete}
					onViewLease={() => undefined}
				/>
			</TooltipProvider>,
		);
		expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();

		const edit = screen.getByRole("button", { name: "Edit Jane Doe" });
		await user.hover(edit);
		expect(await screen.findByRole("tooltip")).toHaveTextContent("Edit");
		await user.click(edit);
		expect(onEdit).toHaveBeenCalledExactlyOnceWith("t1");

		await user.click(screen.getByRole("button", { name: "Delete Jane Doe" }));
		expect(onDelete).toHaveBeenCalledExactlyOnceWith("t1");
	});
});
