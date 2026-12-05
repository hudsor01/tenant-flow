/**
 * The unit delete confirmation (66.4-22 review cycle 2): a soft delete that
 * keeps the unit's lease history and expenses and stops its recurring
 * expenses (`_expense_lifecycle_safety.sql`), and says so before the owner
 * confirms.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Unit } from "#types/core";
import { UnitDeleteDialog } from "../property-units-delete-dialog";

const UNIT: Unit = {
	id: "unit-1",
	property_id: "prop-1",
	owner_user_id: "owner-1",
	unit_number: "4B",
	bedrooms: 2,
	bathrooms: 1,
	square_feet: 850,
	rent_amount: 1500,
	rent_currency: "USD",
	rent_period: "month",
	status: "available",
	created_at: "2024-01-01T00:00:00Z",
	updated_at: "2024-01-01T00:00:00Z",
};

describe("UnitDeleteDialog", () => {
	it("says the unit's expenses are kept and its recurring expenses stop", () => {
		render(
			<UnitDeleteDialog
				deletingUnit={UNIT}
				isPending={false}
				onConfirm={vi.fn()}
				onCancel={vi.fn()}
			/>,
		);
		expect(
			screen.getByRole("heading", { name: "Delete unit 4B?" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"This marks the unit as inactive, so it leaves your unit lists. Its lease history and expenses are kept, and its recurring expenses stop.",
			),
		).toBeInTheDocument();
	});
});
