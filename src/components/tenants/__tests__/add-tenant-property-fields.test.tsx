/**
 * The add-tenant form's unit picker names units as the rest of the app does
 * (formatUnitName): "Unit 4B" for a number, a named unit bare, and the one
 * fallback, "Unnamed unit", for a unit with no number (dashboard audit
 * 2026-12-12).
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useAppForm } from "#lib/forms/form-hook";
import { DEFAULT_PROPERTY } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import type { Property, Unit } from "#types/core";
import { addTenantFormOptions } from "../add-tenant-form-options";
import { AddTenantPropertyFields } from "../add-tenant-property-fields";

const PROPERTY: Property = { ...DEFAULT_PROPERTY, id: "prop-1" };
function unit(id: string, unitNumber: string | null): Unit {
	return {
		id,
		property_id: "prop-1",
		owner_user_id: "owner-1",
		unit_number: unitNumber,
		bedrooms: 2,
		bathrooms: 1,
		square_feet: 850,
		status: "available",
		rent_amount: 1500,
		rent_currency: "USD",
		rent_period: "monthly",
		created_at: "2024-01-01T00:00:00Z",
		updated_at: "2024-01-01T00:00:00Z",
	};
}

const UNITS: Unit[] = [
	unit("unit-1", "4B"),
	unit("unit-2", null),
	unit("unit-3", "Main House"),
];

function Harness() {
	const form = useAppForm({
		...addTenantFormOptions,
		defaultValues: {
			...addTenantFormOptions.defaultValues,
			property_id: "prop-1",
		},
	});
	return (
		<AddTenantPropertyFields
			form={form}
			properties={[PROPERTY]}
			availableUnits={UNITS}
			selectedPropertyId="prop-1"
			onPropertyChange={() => undefined}
		/>
	);
}

describe("AddTenantPropertyFields unit labels", () => {
	it("names each unit, and a unit with no number Unnamed unit", async () => {
		const user = userEvent.setup();
		render(<Harness />);

		await user.click(screen.getByRole("combobox", { name: "Unit (Optional)" }));

		expect(
			(await screen.findAllByRole("option")).map((o) => o.textContent),
		).toEqual(["Unit 4B", "Unnamed unit", "Main House"]);
	});
});
