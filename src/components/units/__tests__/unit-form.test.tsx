/**
 * UnitForm Component Tests
 *
 * PROP-05: clearing the optional Square feet field in the edit path must null
 * the column (send explicit `square_feet: null`) instead of omitting it, while
 * NOT-NULL columns (rent_amount, unit_number, ...) are never sent as null.
 *
 * C-02: the property detail's add-unit drawer and the Unit Management list's
 * Add Unit dialog are gone; their create rules (the preselected property,
 * studios, whole dollars, the new-unit statuses, Cancel) are pinned here on
 * the route form they now open.
 *
 * @vitest-environment jsdom
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { render } from "#test/utils/test-render";
import type { Unit } from "#types/core";
import { UnitForm } from "../unit-form.client";
import "@testing-library/jest-dom/vitest";

// Mock the unit mutation hooks the component imports so a submit resolves
// without PostgREST and the payload assertion captures the real call args.
const { mockCreateUnit, mockUpdateUnit } = vi.hoisted(() => ({
	mockCreateUnit: vi.fn(
		async (
			data: Pick<Unit, "property_id" | "status">,
		): Promise<Pick<Unit, "id" | "property_id" | "status">> => ({
			...data,
			id: "new-unit-id",
		}),
	),
	mockUpdateUnit: vi.fn().mockResolvedValue({ id: "unit-1" }),
}));

vi.mock("#hooks/api/use-unit", () => ({
	useCreateUnitMutation: () => ({
		mutateAsync: mockCreateUnit,
		isPending: false,
	}),
	useUpdateUnitMutation: () => ({
		mutateAsync: mockUpdateUnit,
		isPending: false,
	}),
}));

// The unit form fetches the property list to populate the property select;
// override the factory's queryFn so no real Supabase call happens.
vi.mock("#hooks/api/query-keys/property-keys", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("#hooks/api/query-keys/property-keys")
		>();
	return {
		...actual,
		propertyQueries: {
			...actual.propertyQueries,
			list: () => ({
				queryKey: ["properties", "list"],
				queryFn: () =>
					Promise.resolve({
						data: [
							{
								id: "11111111-1111-4111-8111-111111111111",
								name: "Sunset Apartments",
							},
						],
						count: 1,
					}),
			}),
		},
	};
});

vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({
		user: { id: "user-1", email: "test@example.com" },
		user_id: "user-1",
		isAuthenticated: true,
		isLoading: false,
		session: {},
	}),
}));

const mockRouterPush = vi.fn();
const mockRouterBack = vi.fn();
vi.mock("next/navigation", () => ({
	useRouter: () => ({
		push: mockRouterPush,
		back: mockRouterBack,
	}),
}));

vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

const DEFAULT_UNIT: Unit = {
	id: "unit-1",
	owner_user_id: "user-1",
	property_id: "property-1",
	unit_number: "101",
	bedrooms: 2,
	bathrooms: 1,
	square_feet: 850,
	rent_amount: 1500,
	rent_currency: "USD",
	rent_period: "monthly",
	status: "available",
	created_at: "2024-01-01T00:00:00Z",
	updated_at: "2024-01-01T00:00:00Z",
};

function renderWithQueryClient(ui: ReactElement) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	return render(
		<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
	);
}

describe("UnitForm", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe("Edit Mode (PROP-05)", () => {
		test("renders edit mode with the unit's square feet populated", () => {
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);
			expect(screen.getByLabelText(/square feet/i)).toHaveValue(850);
		});

		test("keeps unknown room counts unknown instead of saving 1", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(
				<UnitForm
					mode="edit"
					unit={{ ...DEFAULT_UNIT, bedrooms: null, bathrooms: null }}
				/>,
			);
			expect(screen.getByLabelText(/bedrooms/i)).toHaveValue(null);
			await user.click(screen.getByRole("button", { name: /save|update/i }));
			await waitFor(() =>
				expect(mockUpdateUnit).toHaveBeenCalledWith(
					expect.objectContaining({
						data: expect.objectContaining({ bedrooms: null, bathrooms: null }),
					}),
				),
			);
		});

		test("clearing Square feet sends square_feet: null in the update payload", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);

			const sqft = screen.getByLabelText(/square feet/i);
			expect(sqft).toHaveValue(850);
			await user.clear(sqft);

			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => {
				expect(mockUpdateUnit).toHaveBeenCalled();
			});
			expect(mockUpdateUnit).toHaveBeenCalledWith(
				expect.objectContaining({
					id: "unit-1",
					data: expect.objectContaining({
						// cleared optional field → explicit null
						square_feet: null,
						// NOT-NULL columns stay non-null
						rent_amount: expect.any(Number),
					}),
				}),
			);
			// The create mutation must not fire in edit mode.
			expect(mockCreateUnit).not.toHaveBeenCalled();
		});

		// 66.4-22 review cycle 5: the property and the number go on every save,
		// so a form loaded before another edit still saves what the owner sees;
		// a sent property refreshes every expense reader, whether or not it
		// changed (unitUpdateInvalidation, expense-invalidation.test.tsx).
		test("sends the unchanged property and number with the rest of the unit", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => expect(mockUpdateUnit).toHaveBeenCalledTimes(1));
			const [variables] = mockUpdateUnit.mock.calls[0] ?? [];
			const { data } = variables as { data: Record<string, unknown> };
			expect(data).toEqual(
				expect.objectContaining({
					property_id: "property-1",
					unit_number: "101",
				}),
			);
		});

		test("sends a changed unit number with the unchanged property", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);
			const number = screen.getByLabelText(/unit number/i);
			await user.clear(number);
			await user.type(number, "7C");
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => expect(mockUpdateUnit).toHaveBeenCalledTimes(1));
			const [variables] = mockUpdateUnit.mock.calls[0] ?? [];
			const { data } = variables as { data: Record<string, unknown> };
			expect(data.unit_number).toBe("7C");
			expect(data.property_id).toBe("property-1");
		});

		test("editing Square feet to a new value sends that number", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);

			const sqft = screen.getByLabelText(/square feet/i);
			await user.clear(sqft);
			await user.type(sqft, "900");

			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => {
				expect(mockUpdateUnit).toHaveBeenCalled();
			});
			expect(mockUpdateUnit).toHaveBeenCalledWith(
				expect.objectContaining({
					data: expect.objectContaining({ square_feet: 900 }),
				}),
			);
		});

		test("uses a whole-dollar rent input and rejects cents inline (FORM-15)", async () => {
			const { toast } = await import("sonner");
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);

			const rent = screen.getByLabelText(/monthly rent/i);
			expect(rent).toHaveAttribute("step", "1");
			await user.clear(rent);
			await user.type(rent, "1500.50");
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			// L-13, A-04: inline under the field, not a toast; the save never runs.
			expect(
				await screen.findByText("Enter whole dollars, like 1500 (no cents)"),
			).toBeInTheDocument();
			expect(mockUpdateUnit).not.toHaveBeenCalled();
			expect(toast.error).not.toHaveBeenCalled();
		});
	});

	// 66.4-22: moving a unit to another property moves its expenses and
	// recurring expenses (`_expense_rule_safety.sql`); the edit form says so.
	describe("the property field's note", () => {
		test("says in edit mode that the unit's expenses move with it", () => {
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);
			expect(
				screen.getByText("Its expenses and recurring expenses move with it."),
			).toBeInTheDocument();
		});

		test("is absent in create mode", () => {
			renderWithQueryClient(<UnitForm mode="create" />);
			expect(
				screen.queryByText("Its expenses and recurring expenses move with it."),
			).toBeNull();
		});
	});

	describe("Edit Mode inline rules (L-13)", () => {
		test("shows a cleared unit number's error inline and does not save", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);

			await user.clear(screen.getByLabelText(/unit number/i));
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			expect(
				await screen.findByText("Unit number is required"),
			).toBeInTheDocument();
			expect(mockUpdateUnit).not.toHaveBeenCalled();
		});
	});

	describe("Create Mode (L-13, A-04)", () => {
		test("shows each missing required field inline and does not create", async () => {
			const { toast } = await import("sonner");
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="create" />);

			await user.click(screen.getByRole("button", { name: /create unit/i }));

			expect(
				await screen.findByText("Property is required"),
			).toBeInTheDocument();
			expect(screen.getByText("Unit number is required")).toBeInTheDocument();
			expect(screen.getByText("Monthly rent is required")).toBeInTheDocument();
			expect(mockCreateUnit).not.toHaveBeenCalled();
			expect(toast.error).not.toHaveBeenCalled();
		});

		// C-02: the Unit Management list's Add Unit dialog is gone; its Cancel
		// (a dead button once, then a DialogClose) is the route form's Cancel,
		// which leaves the modal or the full page without saving.
		test("Cancel goes back without creating", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="create" />);

			await user.type(screen.getByLabelText(/unit number/i), "101");
			await user.click(screen.getByRole("button", { name: "Cancel" }));

			expect(mockRouterBack).toHaveBeenCalledTimes(1);
			expect(mockCreateUnit).not.toHaveBeenCalled();
			expect(mockRouterPush).not.toHaveBeenCalled();
		});
	});

	describe("Create Mode from a property (C-02)", () => {
		const PROPERTY_ID = "11111111-1111-4111-8111-111111111111";

		async function fillRequired(
			user: ReturnType<typeof userEvent.setup>,
			unitNumber: string,
			rent: string,
		) {
			await user.type(screen.getByLabelText(/unit number/i), unitNumber);
			await user.type(screen.getByLabelText(/monthly rent/i), rent);
		}

		test("creates the unit on the ?property= property with the typed values", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(
				<UnitForm mode="create" propertyId={PROPERTY_ID} />,
			);

			await fillRequired(user, "101", "1500");
			const bedrooms = screen.getByLabelText(/bedrooms/i);
			await user.clear(bedrooms);
			await user.type(bedrooms, "0");
			const bathrooms = screen.getByLabelText(/bathrooms/i);
			await user.clear(bathrooms);
			await user.type(bathrooms, "1.5");
			await user.type(screen.getByLabelText(/square feet/i), "850");
			await user.click(screen.getByRole("button", { name: /create unit/i }));

			await waitFor(() => expect(mockCreateUnit).toHaveBeenCalledTimes(1));
			expect(mockCreateUnit).toHaveBeenCalledWith(
				expect.objectContaining({
					property_id: PROPERTY_ID,
					unit_number: "101",
					bedrooms: 0,
					bathrooms: 1.5,
					square_feet: 850,
					rent_amount: 1500,
					status: "available",
				}),
			);
			// The full page returns to the property it was opened from.
			expect(mockRouterPush).toHaveBeenCalledWith(`/properties/${PROPERTY_ID}`);
		});

		// UX-8: a save ended on the property page with no next step.
		test("offers a lease for the unit just created, prefilled with it", async () => {
			const { toast } = await import("sonner");
			const onSuccess = vi.fn();
			const user = userEvent.setup();
			renderWithQueryClient(
				<UnitForm
					mode="create"
					propertyId={PROPERTY_ID}
					onSuccess={onSuccess}
				/>,
			);

			await fillRequired(user, "101", "1500");
			await user.click(screen.getByRole("button", { name: /create unit/i }));

			await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
			expect(toast.success).toHaveBeenCalledExactlyOnceWith(
				"Unit created successfully",
				expect.objectContaining({
					description: "Next, add a lease for this unit.",
					action: { label: "Add a lease", onClick: expect.any(Function) },
				}),
			);
			expect(mockRouterPush).not.toHaveBeenCalled();
			const action = vi.mocked(toast.success).mock.calls[0]?.[1]?.action;
			if (!action || typeof action !== "object" || !("onClick" in action)) {
				throw new Error("the toast carries no action");
			}
			render(
				<button type="button" onClick={action.onClick}>
					{action.label}
				</button>,
			);
			await user.click(screen.getByRole("button", { name: "Add a lease" }));
			expect(mockRouterPush).toHaveBeenCalledExactlyOnceWith(
				`/leases/new?property=${PROPERTY_ID}&unit=new-unit-id`,
			);
		});

		// The lease wizard lists vacant units only.
		test("offers no lease for a unit saved as Maintenance", async () => {
			const { toast } = await import("sonner");
			mockCreateUnit.mockResolvedValueOnce({
				id: "new-unit-id",
				property_id: PROPERTY_ID,
				status: "maintenance",
			});
			const user = userEvent.setup();
			renderWithQueryClient(
				<UnitForm mode="create" propertyId={PROPERTY_ID} />,
			);

			await fillRequired(user, "101", "1500");
			await user.click(screen.getByRole("button", { name: /create unit/i }));

			await waitFor(() =>
				expect(toast.success).toHaveBeenCalledExactlyOnceWith(
					"Unit created successfully",
				),
			);
		});

		test("ignores a ?property= that is not an id", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<UnitForm mode="create" propertyId="../billing" />);

			await fillRequired(user, "101", "1500");
			await user.click(screen.getByRole("button", { name: /create unit/i }));

			expect(
				await screen.findByText("Property is required"),
			).toBeInTheDocument();
			expect(mockCreateUnit).not.toHaveBeenCalled();
		});

		test("rejects cents inline before creating (FORM-12)", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(
				<UnitForm mode="create" propertyId={PROPERTY_ID} />,
			);

			await fillRequired(user, "101", "1500.50");
			await user.click(screen.getByRole("button", { name: /create unit/i }));

			expect(
				await screen.findByText("Enter whole dollars, like 1500 (no cents)"),
			).toBeInTheDocument();
			expect(mockCreateUnit).not.toHaveBeenCalled();
		});

		test("starts Vacant and says which statuses a new unit can take", () => {
			renderWithQueryClient(
				<UnitForm mode="create" propertyId={PROPERTY_ID} />,
			);

			expect(screen.getAllByText("Vacant").length).toBeGreaterThan(0);
			expect(
				screen.getByText("Only Vacant or Maintenance can be set for new units"),
			).toBeInTheDocument();
		});

		test("the edit form offers every status and no new-unit note", () => {
			renderWithQueryClient(<UnitForm mode="edit" unit={DEFAULT_UNIT} />);

			expect(
				screen.queryByText(
					"Only Vacant or Maintenance can be set for new units",
				),
			).not.toBeInTheDocument();
		});
	});
});
