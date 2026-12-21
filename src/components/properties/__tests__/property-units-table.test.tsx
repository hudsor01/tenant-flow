import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Unit } from "#types/core";
import { PropertyUnitsTable } from "../property-units-table";

// Mock useCurrentUser hook
vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({
		user: { id: "user-1", email: "test@example.com" },
		user_id: "user-1",
		isAuthenticated: true,
		isLoading: false,
		session: {},
	}),
}));

// Mock the hooks
const mockUnits: Unit[] = [
	{
		id: "unit-1",
		property_id: "prop-1",
		owner_user_id: "owner-1",
		unit_number: "101",
		bedrooms: 2,
		bathrooms: 1,
		square_feet: 850,
		rent_amount: 1500,
		rent_currency: "USD",
		rent_period: "month",
		status: "available",
		created_at: "2024-01-01T00:00:00Z",
		updated_at: "2024-01-01T00:00:00Z",
	},
	{
		id: "unit-2",
		property_id: "prop-1",
		owner_user_id: "owner-1",
		unit_number: "102",
		bedrooms: 3,
		bathrooms: 2,
		square_feet: 1200,
		rent_amount: 2000,
		rent_currency: "USD",
		rent_period: "month",
		status: "occupied",
		created_at: "2024-01-01T00:00:00Z",
		updated_at: "2024-01-01T00:00:00Z",
	},
	{
		id: "unit-3",
		property_id: "prop-1",
		owner_user_id: "owner-1",
		unit_number: "103",
		bedrooms: 1,
		bathrooms: 1,
		square_feet: 650,
		rent_amount: 1100,
		rent_currency: "USD",
		rent_period: "month",
		status: "maintenance",
		created_at: "2024-01-01T00:00:00Z",
		updated_at: "2024-01-01T00:00:00Z",
	},
];

const mockUseQuery = vi.fn();
const mockUseMutation = vi.fn();

vi.mock("@tanstack/react-query", async () => {
	const actual = await vi.importActual("@tanstack/react-query");
	return {
		...actual,
		useQuery: () => mockUseQuery(),
		useMutation: () => mockUseMutation(),
	};
});

vi.mock("#hooks/api/use-unit", () => ({
	useDeleteUnitMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
}));

vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

// Wrapper component with QueryClientProvider
function createWrapper() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: {
				retry: false,
			},
		},
	});
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
}

describe("PropertyUnitsTable", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseQuery.mockReturnValue({
			data: mockUnits,
			isLoading: false,
			isError: false,
		});
	});

	// properties.property_type is free text: rows written outside the form hold
	// "condo" or "single_family", which are the form's single-unit types all
	// the same (66.2-39 part P). A type outside the set is not single-unit.
	describe("Single-unit types, whatever their case", () => {
		it.each([
			["CONDO", true],
			["condo", true],
			["single_family", true],
			["Townhouse", true],
			["MULTI_UNIT", false],
			["duplex", false],
		])("stored %s shows the single-unit card: %s", (stored, single) => {
			mockUseQuery.mockReturnValue({
				data: mockUnits.slice(0, 1),
				isLoading: false,
				isError: false,
			});
			render(<PropertyUnitsTable propertyId="prop-1" propertyType={stored} />, {
				wrapper: createWrapper(),
			});
			expect(screen.queryByText("Unit Details") !== null).toBe(single);
			expect(screen.queryByText(/Units \(1\)/) !== null).toBe(!single);
		});
	});

	describe("Basic Rendering", () => {
		it("should render units count in header", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(screen.getByText(/Units \(3\)/)).toBeInTheDocument();
		});

		it("should render unit numbers in the table", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(screen.getByText("101")).toBeInTheDocument();
			expect(screen.getByText("102")).toBeInTheDocument();
			expect(screen.getByText("103")).toBeInTheDocument();
		});
	});

	describe("Loading State", () => {
		it("should show loading skeleton when data is loading", () => {
			mockUseQuery.mockReturnValue({
				data: undefined,
				isLoading: true,
				isError: false,
			});

			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			// Should show skeleton placeholders
			expect(screen.getByText("Unit Details")).toBeInTheDocument();
		});
	});

	describe("Error State", () => {
		it("should show error message when query fails", () => {
			mockUseQuery.mockReturnValue({
				data: undefined,
				isLoading: false,
				isError: true,
			});

			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(
				screen.getByText(/failed to load unit details/i),
			).toBeInTheDocument();
		});
	});

	describe("Empty State", () => {
		it("should show empty state message when no units", () => {
			mockUseQuery.mockReturnValue({
				data: [],
				isLoading: false,
				isError: false,
			});

			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(
				screen.getByText(/no units added to this property/i),
			).toBeInTheDocument();
		});
	});

	describe("Status Badges", () => {
		it("should display a Vacant badge for available units (C-06)", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(screen.getByText("Vacant")).toBeInTheDocument();
			expect(screen.queryByText("Available")).not.toBeInTheDocument();
		});

		it("should display Occupied badge for occupied units", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(screen.getByText("Occupied")).toBeInTheDocument();
		});

		it("should display Maintenance badge for maintenance units", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			expect(screen.getByText("Maintenance")).toBeInTheDocument();
		});
	});

	describe("Currency Formatting", () => {
		it("should format rent amounts correctly", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			// $1,500 for unit 101
			expect(screen.getByText("$1,500")).toBeInTheDocument();
			// $2,000 for unit 102
			expect(screen.getByText("$2,000")).toBeInTheDocument();
			// $1,100 for unit 103
			expect(screen.getByText("$1,100")).toBeInTheDocument();
		});
	});

	// C-02: Add and Edit open the unit routes (modals over this page), not
	// drawers of their own.
	describe("Add and Edit open the unit routes", () => {
		it("links Add Unit to the create route with this property", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});

			expect(screen.getByRole("link", { name: /add unit/i })).toHaveAttribute(
				"href",
				"/units/new?property=prop-1",
			);
		});

		it("links the empty state's first unit to the same route", () => {
			mockUseQuery.mockReturnValue({
				data: [],
				isLoading: false,
				isError: false,
			});
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});

			expect(
				screen.getByRole("link", { name: /add your first unit/i }),
			).toHaveAttribute("href", "/units/new?property=prop-1");
		});

		it("links a row's Edit to that unit's edit route", async () => {
			const user = userEvent.setup();
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});

			await user.click(
				screen.getByRole("button", { name: "Actions for unit 101" }),
			);

			expect(
				await screen.findByRole("menuitem", { name: /edit/i }),
			).toHaveAttribute("href", "/units/unit-1/edit?property=prop-1");
		});

		it("links the single-unit card's Edit unit to its edit route", () => {
			mockUseQuery.mockReturnValue({
				data: mockUnits.slice(0, 1),
				isLoading: false,
				isError: false,
			});
			render(<PropertyUnitsTable propertyId="prop-1" propertyType="CONDO" />, {
				wrapper: createWrapper(),
			});

			expect(screen.getByRole("link", { name: /edit unit/i })).toHaveAttribute(
				"href",
				"/units/unit-1/edit?property=prop-1",
			);
		});

		it("asks a single-unit type with no unit, and One unit opens the create route", () => {
			mockUseQuery.mockReturnValue({
				data: [],
				isLoading: false,
				isError: false,
			});
			render(<PropertyUnitsTable propertyId="prop-1" propertyType="CONDO" />, {
				wrapper: createWrapper(),
			});

			expect(
				screen.getByText(
					"No units yet. Does this property have one unit or several?",
				),
			).toBeInTheDocument();
			expect(screen.getByRole("link", { name: "One unit" })).toHaveAttribute(
				"href",
				"/units/new?property=prop-1",
			);
		});
	});

	// Fix list 2026-12 UX-5: a single-unit type drew its first unit alone and
	// hid the rest, with Add Unit and Import Units.
	describe("the type never hides a unit", () => {
		const show = (units: Unit[], propertyType: string) => {
			mockUseQuery.mockReturnValue({
				data: units,
				isLoading: false,
				isError: false,
			});
			return <PropertyUnitsTable propertyId="prop-1" {...{ propertyType }} />;
		};

		it.each(["TOWNHOUSE", "townhouse", "CONDO", "SINGLE_FAMILY"])(
			"a %s with three units lists all three, with add and import",
			(type) => {
				render(show(mockUnits, type), { wrapper: createWrapper() });

				expect(screen.getByText("Units (3)")).toBeInTheDocument();
				for (const number of ["101", "102", "103"]) {
					expect(screen.getByText(number)).toBeInTheDocument();
				}
				expect(screen.getByRole("link", { name: "Add Unit" })).toBeVisible();
				expect(
					screen.getByRole("button", { name: "Import Units" }),
				).toBeVisible();
			},
		);

		it("keeps listing every unit when the type changes to a single-unit one", () => {
			const { rerender } = render(show(mockUnits, "MULTI_UNIT"), {
				wrapper: createWrapper(),
			});
			rerender(show(mockUnits, "CONDO"));
			expect(screen.getAllByRole("button", { name: /^Actions/ })).toHaveLength(
				3,
			);
		});

		it("offers another unit from the one-unit card", () => {
			render(show(mockUnits.slice(0, 1), "TOWNHOUSE"), {
				wrapper: createWrapper(),
			});
			expect(
				screen.getByRole("link", { name: "Add another unit" }),
			).toHaveAttribute("href", "/units/new?property=prop-1");
		});

		it("Several units shows Add Unit and Import Units, keeps focus, and stays with the first unit", async () => {
			const user = userEvent.setup();
			const { rerender } = render(show([], "TOWNHOUSE"), {
				wrapper: createWrapper(),
			});
			expect(screen.queryByRole("button", { name: "Import Units" })).toBeNull();

			await user.click(screen.getByRole("button", { name: "Several units" }));

			expect(
				screen.getByRole("button", { name: "Import Units" }),
			).toBeVisible();
			expect(document.activeElement).toBe(
				screen.getByRole("region", { name: "Units (0)" }),
			);
			// An import's first row lands: the dialog's table view must not swap
			// to the one-unit card under it.
			rerender(show(mockUnits.slice(0, 1), "TOWNHOUSE"));
			expect(screen.getByText("Units (1)")).toBeInTheDocument();
		});

		it("keeps the focused region when a delete leaves one unit and the card returns", () => {
			const { rerender } = render(show(mockUnits.slice(0, 2), "CONDO"), {
				wrapper: createWrapper(),
			});
			const region = screen.getByRole("region", { name: "Units (2)" });
			region.focus();
			rerender(show(mockUnits.slice(0, 1), "CONDO"));
			expect(document.activeElement).toBe(
				screen.getByRole("region", { name: /Unit Details/ }),
			);
		});
	});

	describe("Table Structure", () => {
		it("should have correct column headers", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});

			expect(
				screen.getByRole("columnheader", { name: /unit #/i }),
			).toBeInTheDocument();
			// Use exact match for "Rent" to avoid matching "Current Tenant"
			expect(
				screen.getByRole("columnheader", { name: /^Rent$/i }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("columnheader", { name: /status/i }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("columnheader", { name: /actions/i }),
			).toBeInTheDocument();
		});
	});

	describe("Accessibility", () => {
		it("should have proper table semantics", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});

			expect(screen.getByRole("table")).toBeInTheDocument();
		});

		it("should have action buttons with aria-labels", () => {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});

			// Check for action menu buttons
			const actionButtons = screen.getAllByRole("button", {
				name: /actions for unit/i,
			});
			expect(actionButtons.length).toBe(3); // One per unit
		});
	});

	// C-01: the deleted unit's row (and its actions menu, the opener) leaves
	// the table when it refetches, so a confirmed delete sends focus to the
	// units card; Cancel returns it to the row's actions menu.
	describe("Focus after the delete confirmation closes", () => {
		async function openDelete(user: ReturnType<typeof userEvent.setup>) {
			render(<PropertyUnitsTable propertyId="prop-1" />, {
				wrapper: createWrapper(),
			});
			await user.click(
				screen.getByRole("button", { name: "Actions for unit 101" }),
			);
			await user.click(
				await screen.findByRole("menuitem", { name: /delete/i }),
			);
			return screen.findByRole("alertdialog");
		}

		it("sends focus to the units card after a confirmed delete", async () => {
			const user = userEvent.setup();
			const dialog = await openDelete(user);

			await user.click(within(dialog).getByRole("button", { name: "Delete" }));

			await waitFor(() =>
				expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
			);
			await waitFor(() =>
				expect(document.activeElement).toBe(
					screen.getByRole("region", { name: /Units \(3\)/ }),
				),
			);
		});

		it("returns focus to the row's actions menu on Cancel", async () => {
			const user = userEvent.setup();
			const dialog = await openDelete(user);

			await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

			await waitFor(() =>
				expect(document.activeElement).toBe(
					screen.getByRole("button", { name: "Actions for unit 101" }),
				),
			);
		});
	});
});
