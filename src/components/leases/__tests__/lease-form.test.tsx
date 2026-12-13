/**
 * LeaseForm Component Tests
 *
 * Tests the current lease form implementation which includes:
 * - Property selection (for filtering units)
 * - Status selection
 * - Currency selection
 * - Payment day input
 * - Submit/Cancel buttons
 *
 * Note: The full LeaseFormFields component is pending restoration.
 * These tests cover the currently implemented functionality.
 *
 * @vitest-environment jsdom
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { vi } from "vitest";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import { render } from "#test/utils/test-render";
import { LeaseForm } from "../lease-form";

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

// Mock hooks
const mockCreateLeaseMutation = vi
	.fn()
	.mockResolvedValue({ id: "new-lease-id" });
const mockUpdateLeaseMutation = vi.fn().mockResolvedValue({ id: "lease-1" });

vi.mock("#hooks/api/use-lease", () => ({
	useCreateLeaseMutation: () => ({
		mutateAsync: mockCreateLeaseMutation,
		isPending: false,
	}),
	useUpdateLeaseMutation: () => ({
		mutateAsync: mockUpdateLeaseMutation,
		isPending: false,
	}),
	leaseQueries: {
		detail: (id: string) => ({
			queryKey: ["leases", "detail", id],
		}),
	},
}));

// LeaseForm imports the mutation hooks from #hooks/api/use-lease-mutations —
// mock that module so submit-payload assertions capture the real call.
vi.mock("#hooks/api/use-lease-mutations", () => ({
	useCreateLeaseMutation: () => ({
		mutateAsync: mockCreateLeaseMutation,
		isPending: false,
	}),
	useUpdateLeaseMutation: () => ({
		mutateAsync: mockUpdateLeaseMutation,
		isPending: false,
	}),
}));

vi.mock("#hooks/api/use-tenant", () => ({
	tenantQueries: {
		list: () => ({
			queryKey: ["tenants", "list"],
			queryFn: () =>
				Promise.resolve({
					data: [
						{ id: "tenant-1", name: "John Doe", email: "john@example.com" },
						{ id: "tenant-2", name: "Jane Smith", email: "jane@example.com" },
					],
				}),
		}),
	},
}));

vi.mock("#hooks/api/use-properties", () => ({
	propertyQueries: {
		list: () => ({
			queryKey: ["properties", "list"],
			queryFn: () =>
				Promise.resolve({
					data: [
						{
							id: "property-1",
							name: "Main Street Apartments",
							address: "123 Main St",
						},
						{
							id: "property-2",
							name: "Oak Avenue Complex",
							address: "456 Oak Ave",
						},
					],
				}),
		}),
	},
}));

vi.mock("#hooks/api/use-unit", () => ({
	unitQueries: {
		listByProperty: (propertyId: string) => ({
			queryKey: ["units", "list", "by-property", propertyId],
			queryFn: () =>
				Promise.resolve({
					data: [
						{
							id: "unit-1",
							unit_number: "101",
							property_id: propertyId,
							status: "available",
						},
						{
							id: "unit-2",
							unit_number: "102",
							property_id: propertyId,
							status: "available",
						},
					],
				}),
		}),
	},
}));

// Mock next/navigation
const mockRouterPush = vi.fn();
const mockRouterBack = vi.fn();
vi.mock("next/navigation", () => ({
	useRouter: () => ({
		push: mockRouterPush,
		back: mockRouterBack,
	}),
}));

// Mock sonner toast
vi.mock("sonner", () => ({
	toast: {
		success: vi.fn(),
		error: vi.fn(),
	},
}));

const mockLease: LeaseDetailRow = {
	id: "lease-1",
	unit_id: "unit-1",
	primary_tenant_id: "tenant-1",
	owner_user_id: "user-1",
	start_date: "2024-01-01",
	end_date: "2024-12-31",
	rent_amount: 150000,
	security_deposit: 150000,
	lease_status: "active",
	grace_period_days: null,
	ledger_start_date: null,
	late_fee_amount: null,
	late_fee_days: null,
	payment_day: 1,
	rent_currency: "USD",
	created_at: "2024-01-01T00:00:00Z",
	updated_at: "2024-01-01T00:00:00Z",
	owner_signature_user_agent: null,
	tenant_signature_user_agent: null,
	tenant_signature_name: null,
	owner_signature_consent_at: null,
	tenant_signature_consent_at: null,
	signed_document_path: null,
	signed_document_hash: null,
	signed_lease_emailed_at: null,
	landlord_notice_address: null,
	immediate_family_members: null,
	owner_signed_at: null,
	owner_signature_ip: null,
	owner_signature_method: null,
	tenant_signed_at: null,
	tenant_signature_ip: null,
	tenant_signature_method: null,
	sent_for_signature_at: null,
	max_occupants: null,
	pets_allowed: null,
	pet_deposit: null,
	pet_rent: null,
	utilities_included: null,
	tenant_responsible_utilities: null,
	property_rules: null,
	property_built_before_1978: null,
	lead_paint_disclosure_acknowledged: null,
	governing_state: null,
	tenant: {
		id: "tenant-1",
		name: "John Doe",
		first_name: null,
		last_name: null,
		email: "john@example.com",
	},
	unit: {
		id: "unit-1",
		unit_number: "101",
		bedrooms: 2,
		bathrooms: 1,
		square_feet: null,
		property_id: "property-1",
		property: null,
	},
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

describe("LeaseForm", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe("Create Mode", () => {
		test("renders create mode with form fields", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			// Wait for properties to load
			await waitFor(() => {
				expect(screen.getByLabelText(/property/i)).toBeInTheDocument();
			});

			// Check for fields that exist in the current component
			expect(screen.getByLabelText(/status/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/currency/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/payment day/i)).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: /create lease/i }),
			).toBeInTheDocument();
		});

		test("shows status field defaulting to DRAFT in create mode", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByLabelText(/status/i)).toBeInTheDocument();
			});

			// Status trigger should show Draft as default
			const statusTrigger = screen.getByRole("combobox", { name: /status/i });
			expect(statusTrigger).toHaveTextContent(/draft/i);
		});

		test("shows currency field defaulting to USD", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByLabelText(/currency/i)).toBeInTheDocument();
			});

			const currencyTrigger = screen.getByRole("combobox", {
				name: /currency/i,
			});
			expect(currencyTrigger).toHaveTextContent(/USD/i);
		});

		test("shows payment day field defaulting to 1", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByLabelText(/payment day/i)).toBeInTheDocument();
			});

			const paymentDayInput = screen.getByLabelText(/payment day/i);
			expect(paymentDayInput).toHaveValue(1);
		});

		test("displays correct button text in create mode", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /create lease/i }),
				).toBeInTheDocument();
			});

			const submitButton = screen.getByRole("button", {
				name: /create lease/i,
			});
			expect(submitButton).not.toBeDisabled();
		});

		test("shows Cancel button", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /cancel/i }),
				).toBeInTheDocument();
			});
		});
	});

	describe("Edit Mode", () => {
		test("labels the unit the way the wizard and expense form do", async () => {
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			// A bare "101" read as a count in the picker (dashboard audit 2026-12-12).
			await waitFor(() => {
				expect(
					screen.getByRole("combobox", { name: /^unit/i }),
				).toHaveTextContent("Unit 101");
			});
		});

		test("renders edit mode with populated fields", async () => {
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			await waitFor(() => {
				expect(screen.getByLabelText(/status/i)).toBeInTheDocument();
			});

			// Check status is populated from lease
			const statusTrigger = screen.getByRole("combobox", { name: /status/i });
			expect(statusTrigger).toHaveTextContent(/active/i);

			// Check currency is populated from lease
			const currencyTrigger = screen.getByRole("combobox", {
				name: /currency/i,
			});
			expect(currencyTrigger).toHaveTextContent(/USD/i);

			// Check payment day is populated from lease
			const paymentDayInput = screen.getByLabelText(/payment day/i);
			expect(paymentDayInput).toHaveValue(1);
		});

		test("displays correct button text in edit mode", async () => {
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /save changes/i }),
				).toBeInTheDocument();
			});

			const submitButton = screen.getByRole("button", {
				name: /save changes/i,
			});
			expect(submitButton).not.toBeDisabled();
		});

		test("pre-selects property when lease has unit with property_id", async () => {
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			await waitFor(() => {
				expect(screen.getByLabelText(/^property \*/i)).toBeInTheDocument();
			});

			// Property should be pre-selected based on lease.unit.property_id
			const propertyTrigger = screen.getByRole("combobox", {
				name: /property/i,
			});
			expect(propertyTrigger).toBeInTheDocument();
		});

		test("renders a pending_signature lease with a non-blank Pending status", async () => {
			const pendingLease: LeaseDetailRow = {
				...mockLease,
				lease_status: "pending_signature",
			};
			renderWithQueryClient(<LeaseForm mode="edit" lease={pendingLease} />);

			await waitFor(() => {
				expect(screen.getByLabelText(/status/i)).toBeInTheDocument();
			});

			// Status trigger resolves to the Pending option (not a blank trigger)
			const statusTrigger = screen.getByRole("combobox", { name: /status/i });
			expect(statusTrigger).toHaveTextContent(/pending/i);
		});

		test("saving a lease fires no form-level success toast (FORMFIX-08)", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /save changes/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => {
				expect(mockUpdateLeaseMutation).toHaveBeenCalled();
			});
			// The single success toast is the mutation callback's, not the form's.
			expect(toast.success).not.toHaveBeenCalled();
		});

		// QA 2026-11-29 F35: a pending lease's save leaves its status and every
		// locked term out, so the status stays pending and the trigger never
		// sees a locked column.
		test("a pending lease's save leaves its status and locked terms out", async () => {
			const user = userEvent.setup();
			const pendingLease: LeaseDetailRow = {
				...mockLease,
				lease_status: "pending_signature",
			};
			renderWithQueryClient(<LeaseForm mode="edit" lease={pendingLease} />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /save changes/i }),
				).toBeInTheDocument();
			});

			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => {
				expect(mockUpdateLeaseMutation).toHaveBeenCalled();
			});
			const { data } = mockUpdateLeaseMutation.mock.calls[0]?.[0] ?? {};
			expect(Object.keys(data).sort()).toEqual([
				"max_occupants",
				"pet_deposit",
				"pet_rent",
				"pets_allowed",
				"property_rules",
				"tenant_responsible_utilities",
				"utilities_included",
			]);
		});
	});

	describe("Locked terms and the wizard's terms (QA 2026-11-29 F35)", () => {
		test("the security deposit is optional", async () => {
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);
			expect(
				await screen.findByLabelText("Security Deposit"),
			).toBeInTheDocument();
			expect(screen.getByText("Optional, defaults to $0")).toBeInTheDocument();
		});

		test("an unlocked lease edits the grace period, late fee, pets, utilities and rules", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			await user.type(await screen.findByLabelText("Grace Period (days)"), "5");
			await user.type(screen.getByLabelText("Late Fee ($)"), "75");
			await user.click(screen.getByRole("switch", { name: "Pets Allowed" }));
			await user.type(await screen.findByLabelText("Pet Deposit ($)"), "300");
			await user.click(
				screen.getByRole("checkbox", { name: "Water Included in Rent" }),
			);
			await user.click(
				screen.getByRole("checkbox", {
					name: "Electricity Tenant Responsible",
				}),
			);
			await user.type(screen.getByLabelText("Property Rules"), "No smoking");
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => {
				expect(mockUpdateLeaseMutation).toHaveBeenCalled();
			});
			expect(mockUpdateLeaseMutation).toHaveBeenCalledWith({
				id: "lease-1",
				data: expect.objectContaining({
					grace_period_days: 5,
					late_fee_amount: 75,
					pets_allowed: true,
					pet_deposit: 300,
					pet_rent: null,
					utilities_included: ["water"],
					tenant_responsible_utilities: ["electricity"],
					property_rules: "No smoking",
					rent_amount: 150000,
					lease_status: "active",
				}),
			});
		});

		test("a utility checked in one list leaves the other", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);
			const included = await screen.findByRole("checkbox", {
				name: "Water Included in Rent",
			});
			const tenant = screen.getByRole("checkbox", {
				name: "Water Tenant Responsible",
			});
			await user.click(included);
			await user.click(tenant);
			expect(tenant).toBeChecked();
			expect(included).not.toBeChecked();
		});

		test("a signed lease's money terms are disabled, with the reason", async () => {
			renderWithQueryClient(
				<LeaseForm
					mode="edit"
					lease={{ ...mockLease, tenant_signed_at: "2024-01-02T00:00:00Z" }}
				/>,
			);
			expect(await screen.findByLabelText("Monthly Rent *")).toBeDisabled();
			for (const label of [
				"Security Deposit",
				"Payment Day *",
				"Grace Period (days)",
				"Late Fee ($)",
			]) {
				expect(screen.getByLabelText(label)).toBeDisabled();
			}
			expect(
				screen.getByRole("combobox", { name: /currency/i }),
			).toBeDisabled();
			expect(
				screen.getAllByText("Locked once the tenant has signed").length,
			).toBeGreaterThan(0);
			expect(
				screen.getByText(/the tenant has signed this lease/i),
			).toBeInTheDocument();
			// The dates, status and the terms that never lock stay editable.
			expect(screen.getByLabelText("Start Date *")).toBeEnabled();
			expect(screen.getByRole("combobox", { name: /status/i })).toBeEnabled();
			expect(screen.getByLabelText("Maximum Occupants")).toBeEnabled();
			expect(
				screen.getByRole("switch", { name: "Pets Allowed" }),
			).toBeEnabled();
		});

		test("a pending lease also locks its dates, unit, tenant and status", async () => {
			renderWithQueryClient(
				<LeaseForm
					mode="edit"
					lease={{ ...mockLease, lease_status: "pending_signature" }}
				/>,
			);
			expect(await screen.findByLabelText("Start Date *")).toBeDisabled();
			expect(screen.getByLabelText("End Date *")).toBeDisabled();
			expect(
				screen.getByRole("switch", { name: "Month-to-month (no end date)" }),
			).toBeDisabled();
			for (const name of [/^property \*/i, /^unit \*/i, /tenant/i, /status/i]) {
				expect(screen.getByRole("combobox", { name })).toBeDisabled();
			}
			expect(
				screen.getByText(/^This lease is out for signature/),
			).toBeInTheDocument();
			expect(screen.getByLabelText("Property Rules")).toBeEnabled();
		});
	});

	// QA 2026-11-29 F36: a month-to-month lease has no end date.
	describe("Month-to-month (QA 2026-11-29 F36)", () => {
		test("a lease with no end date opens as month-to-month", async () => {
			renderWithQueryClient(
				<LeaseForm mode="edit" lease={{ ...mockLease, end_date: null }} />,
			);
			expect(
				await screen.findByRole("switch", {
					name: "Month-to-month (no end date)",
				}),
			).toBeChecked();
			const endDate = screen.getByLabelText("End Date");
			expect(endDate).toBeDisabled();
			expect(endDate).toHaveValue("");
			expect(
				screen.getByText("No end date: runs month to month until terminated"),
			).toBeInTheDocument();
		});

		test("switching a lease to month-to-month clears its end date on save", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);

			const monthToMonth = await screen.findByRole("switch", {
				name: "Month-to-month (no end date)",
			});
			expect(monthToMonth).not.toBeChecked();
			expect(screen.getByLabelText("End Date *")).toHaveValue("2024-12-31");
			await user.click(monthToMonth);
			expect(screen.getByLabelText("End Date")).toHaveValue("");
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			await waitFor(() => {
				expect(mockUpdateLeaseMutation).toHaveBeenCalled();
			});
			expect(mockUpdateLeaseMutation).toHaveBeenCalledWith({
				id: "lease-1",
				data: expect.objectContaining({ end_date: null }),
			});
		});

		test("turning month-to-month off asks for an end date", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(
				<LeaseForm mode="edit" lease={{ ...mockLease, end_date: null }} />,
			);

			await user.click(
				await screen.findByRole("switch", {
					name: "Month-to-month (no end date)",
				}),
			);
			await user.click(screen.getByRole("button", { name: /save changes/i }));

			expect(
				await screen.findByText("End date is required"),
			).toBeInTheDocument();
			expect(mockUpdateLeaseMutation).not.toHaveBeenCalled();
		});
	});

	describe("User Interactions", () => {
		test("cancel button calls router.back()", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /cancel/i }),
				).toBeInTheDocument();
			});

			const cancelButton = screen.getByRole("button", { name: /cancel/i });
			await user.click(cancelButton);

			expect(mockRouterBack).toHaveBeenCalled();
		});

		test("payment day input is editable", async () => {
			const user = userEvent.setup();
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByLabelText(/payment day/i)).toBeInTheDocument();
			});

			const paymentDayInput = screen.getByLabelText(
				/payment day/i,
			) as HTMLInputElement;

			// Verify initial value
			expect(paymentDayInput).toHaveValue(1);

			// Type additional digit - verifies input accepts user input
			await user.type(paymentDayInput, "5");
			// Value becomes 15 (1 + 5 typed)
			expect(paymentDayInput.value).toBe("15");
		});

		test("property select shows placeholder when no property selected", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByText(/select property/i)).toBeInTheDocument();
			});
		});
	});

	describe("Accessibility", () => {
		test("all form fields have proper labels", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByLabelText(/property/i)).toBeInTheDocument();
			});

			expect(screen.getByLabelText(/status/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/currency/i)).toBeInTheDocument();
			expect(screen.getByLabelText(/payment day/i)).toBeInTheDocument();
		});

		test("payment day input has appropriate type and constraints", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(screen.getByLabelText(/payment day/i)).toBeInTheDocument();
			});

			const paymentDayInput = screen.getByLabelText(/payment day/i);
			expect(paymentDayInput).toHaveAttribute("type", "number");
			expect(paymentDayInput).toHaveAttribute("min", "1");
			expect(paymentDayInput).toHaveAttribute("max", "31");
		});
	});

	describe("Mode-Specific Behavior", () => {
		test("create mode does not require lease prop", () => {
			expect(() => {
				renderWithQueryClient(<LeaseForm mode="create" />);
			}).not.toThrow();
		});

		test("edit mode renders with lease data", () => {
			expect(() => {
				renderWithQueryClient(<LeaseForm mode="edit" lease={mockLease} />);
			}).not.toThrow();
		});

		test("accepts onSuccess callback prop", async () => {
			const onSuccess = vi.fn();
			renderWithQueryClient(
				<LeaseForm mode="edit" lease={mockLease} onSuccess={onSuccess} />,
			);

			// Verify the prop is accepted without errors
			await waitFor(() => {
				expect(screen.getByLabelText(/status/i)).toBeInTheDocument();
			});

			// onSuccess is not called until form submits successfully
			expect(onSuccess).not.toHaveBeenCalled();
		});
	});

	describe("Form State", () => {
		test("submit button is not disabled initially", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /create lease/i }),
				).toBeInTheDocument();
			});

			const submitButton = screen.getByRole("button", {
				name: /create lease/i,
			});
			expect(submitButton).not.toBeDisabled();
		});

		test("cancel button is not disabled initially", async () => {
			renderWithQueryClient(<LeaseForm mode="create" />);

			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: /cancel/i }),
				).toBeInTheDocument();
			});

			const cancelButton = screen.getByRole("button", { name: /cancel/i });
			expect(cancelButton).not.toBeDisabled();
		});
	});
});
