/**
 * The property page's two edit controls say what each edits, and its unit card
 * names its unit (QA 2026-11-28, C-05 and L-13).
 *
 * The header's "Edit" opened the property form and the Unit Details card's
 * "Edit" opened the unit's edit form: two "Edit" controls doing different
 * things on one page. They read "Edit property" and "Edit unit". The card never showed
 * the unit's number; its title now carries it.
 */
import { render as rtlRender, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PropertyDetails } from "#app/(owner)/properties/property-details.client";
import { DEFAULT_PROPERTY } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import type { Unit } from "#types/core";
import { SingleUnitCard } from "../property-units-single-view";

vi.mock("#components/documents/documents-section", () => ({
	DocumentsSection: () => null,
}));
vi.mock("#components/expenses/property-expenses-card", () => ({
	PropertyExpensesCard: () => null,
}));
vi.mock("#components/key-dates/property-key-dates-card", () => ({
	PropertyKeyDatesCard: () => null,
}));
vi.mock("#components/properties/property-image-gallery", () => ({
	PropertyImageGallery: () => null,
}));
vi.mock("#components/properties/property-performance-section", () => ({
	PropertyPerformanceSection: () => null,
}));
vi.mock("#components/properties/property-units-table", () => ({
	PropertyUnitsTable: () => null,
}));
vi.mock("#hooks/api/use-property-mutations", () => ({
	useDeletePropertyMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const UNIT: Unit = {
	id: "unit-1",
	property_id: "property-1",
	owner_user_id: "owner-1",
	unit_number: "QA-1",
	bedrooms: 2,
	bathrooms: 1,
	square_feet: 850,
	rent_amount: 1500,
	rent_currency: "USD",
	rent_period: "month",
	status: "available",
	created_at: "2026-01-01T00:00:00Z",
	updated_at: "2026-01-01T00:00:00Z",
};

describe("the property page's edit controls", () => {
	it('names the header control "Edit property"', () => {
		render(<PropertyDetails property={DEFAULT_PROPERTY} />);
		const link = screen.getByRole("link", { name: "Edit property" });
		expect(link).toHaveAttribute(
			"href",
			`/properties/${DEFAULT_PROPERTY.id}/edit`,
		);
		expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
	});

	it('names the unit card\'s control "Edit unit" and the card its unit', () => {
		rtlRender(<SingleUnitCard unit={UNIT} />);
		expect(screen.getByText("QA-1")).toBeInTheDocument();
		expect(screen.getByText(/Unit Details/).textContent).toBe(
			"Unit Details· QA-1",
		);
		// C-02: the unit's edit route, a modal over the property page.
		expect(screen.getByRole("link", { name: "Edit unit" })).toHaveAttribute(
			"href",
			"/units/unit-1/edit?property=property-1",
		);
		expect(screen.getByText("Vacant")).toBeInTheDocument();
	});
});
