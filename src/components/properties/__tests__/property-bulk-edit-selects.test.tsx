/**
 * S-02 (D9): the bulk-edit Status and Property type selects were hand-styled
 * 36px native selects with a focus:ring-primary/20 ring that read under WCAG
 * 1.4.11's 3:1. They render through NativeSelect: 44px, the opaque ring-ring
 * focus ring, full width in their field.
 *
 * @vitest-environment jsdom
 */

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PropertyBulkEditDialog } from "../property-bulk-edit-dialog";

describe("PropertyBulkEditDialog selects", () => {
	it("draws Status and Property type as the 44px NativeSelect", () => {
		render(
			<PropertyBulkEditDialog
				open
				selectedCount={2}
				bulkEditStatus="active"
				bulkEditType={null}
				applyBulkStatus
				applyBulkType={false}
				isSaving={false}
				onOpenChange={vi.fn()}
				onStatusChange={vi.fn()}
				onTypeChange={vi.fn()}
				onApplyStatusChange={vi.fn()}
				onApplyTypeChange={vi.fn()}
				onSubmit={vi.fn()}
			/>,
		);

		for (const name of ["Status", "Property type"]) {
			const select = screen.getByLabelText(name);
			expect(select).toHaveAttribute("data-slot", "native-select");
			expect(select).toHaveClass("h-11", "focus-visible:ring-ring");
			expect(select.className).not.toContain("ring-primary/20");
			expect(select.parentElement).toHaveClass("w-full");
		}
		expect(screen.getByLabelText("Property type")).toBeDisabled();
		// "Inactive" is a delete the app cannot undo: only Delete sets it.
		expect(
			within(screen.getByLabelText("Status"))
				.getAllByRole("option")
				.map((option) => option.textContent),
		).toEqual(["Active", "Sold"]);
	});
});
