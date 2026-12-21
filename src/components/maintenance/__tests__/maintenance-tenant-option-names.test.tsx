/**
 * @vitest-environment jsdom
 * Every tenant option in the maintenance form has a name (66.2-39 fix round 4,
 * Part 8h; WCAG 4.1.2).
 *
 * An option read `{first_name} {last_name}`, so a tenant saved with only
 * `name`, or only an email, rendered an empty option: axe's
 * aria-toggle-field-name failed the open tenant list on /maintenance/new and
 * on a request's edit page. An option now falls back to the tenant's name,
 * then the email.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useMaintenanceForm } from "#hooks/use-maintenance-form";
import { render } from "#test/utils/test-render";
import { MaintenanceFormFields } from "../maintenance-form-fields";

// The form's vendor picker reads the owner's vendors; none here.
vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({ isLoading: false }),
}));
vi.mock("#hooks/api/query-keys/vendor-keys", () => ({
	vendorQueries: {
		lists: () => ["vendors", "list"],
		allActive: () => ({
			queryKey: ["vendors", "list", "all-active"],
			queryFn: async () => [],
		}),
	},
}));

// Each tenant leases the harness's unit: the picker offers the chosen unit's
// lease tenants (QA 2026-11-29 F40).
const { UNIT_LEASES } = vi.hoisted(() => ({
	UNIT_LEASES: [
		{
			id: "lease-1",
			start_date: "2024-01-01",
			end_date: null,
			rent_amount: 1500,
			status: "active",
			unit_id: "unit-1",
		},
	],
}));

vi.mock("#hooks/api/use-tenant", () => ({
	useAllTenants: () => ({
		data: [
			{
				id: "t1",
				first_name: "Ada",
				last_name: "Park",
				name: null,
				email: "ada@example.com",
				leases: UNIT_LEASES,
			},
			{
				id: "t2",
				first_name: null,
				last_name: null,
				name: "Bo Lin",
				email: "bo@example.com",
				leases: UNIT_LEASES,
			},
			{
				id: "t3",
				first_name: null,
				last_name: null,
				name: null,
				email: "cy@example.com",
				leases: UNIT_LEASES,
			},
		],
	}),
}));

function Harness() {
	const form = useMaintenanceForm({
		mode: "create",
		defaultValues: { unit_id: "unit-1" },
	});
	return (
		<MaintenanceFormFields
			form={form}
			propertiesData={[]}
			unitsByProperty={new Map()}
		/>
	);
}

describe("the maintenance form's tenant options", () => {
	it("each read a name", async () => {
		const user = userEvent.setup();
		render(<Harness />);
		await user.click(screen.getByRole("combobox", { name: /tenant/i }));
		expect(
			screen.getAllByRole("option").map((option) => option.textContent),
		).toEqual(["Ada Park", "Bo Lin", "cy@example.com"]);
	});
});
