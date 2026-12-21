/**
 * @vitest-environment jsdom
 * QA 2026-11-29 F40: the maintenance form's tenant picker listed every
 * tenant, so a request could name a tenant who never lived in the unit, and
 * the unit and tenant triggers were labelled twice (htmlFor and
 * aria-labelledby on the same label). The picker now waits for a unit and
 * offers the tenants on that unit's active or pending leases.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { useMaintenanceForm } from "#hooks/use-maintenance-form";
import { render } from "#test/utils/test-render";
import type { Property, Unit } from "#types/core";
import { MaintenanceFormFields } from "../maintenance-form-fields";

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

const { lease } = vi.hoisted(() => ({
	lease: (unitId: string, status: string) => ({
		id: `lease-${unitId}-${status}`,
		start_date: "2026-01-01",
		end_date: null,
		rent_amount: 1500,
		status,
		unit_id: unitId,
	}),
}));

vi.mock("#hooks/api/use-tenant", () => ({
	useAllTenants: () => ({
		data: [
			{
				id: "t-ada",
				first_name: "Ada",
				last_name: "Park",
				name: null,
				email: "ada@example.com",
				leases: [lease("u-101", "active")],
			},
			{
				id: "t-bo",
				first_name: "Bo",
				last_name: "Lin",
				name: null,
				email: "bo@example.com",
				leases: [lease("u-101", "pending_signature")],
			},
			{
				id: "t-cy",
				first_name: "Cy",
				last_name: "Moss",
				name: null,
				email: "cy@example.com",
				leases: [lease("u-101", "terminated"), lease("u-102", "active")],
			},
			{
				id: "t-di",
				first_name: "Di",
				last_name: "Ray",
				name: null,
				email: "di@example.com",
				leases: [],
			},
		],
	}),
}));

const PROPERTIES = [{ id: "p-1", name: "Elm Court" }] as Property[];
const UNITS = new Map<string, Unit[]>([
	[
		"p-1",
		[
			{ id: "u-101", unit_number: "101", property_id: "p-1" },
			{ id: "u-102", unit_number: "102", property_id: "p-1" },
			{ id: "u-103", unit_number: "103", property_id: "p-1" },
		] as Unit[],
	],
]);

function Harness() {
	const form = useMaintenanceForm({ mode: "create" });
	return (
		<MaintenanceFormFields
			form={form}
			propertiesData={PROPERTIES}
			unitsByProperty={UNITS}
		/>
	);
}

async function pickUnit(user: ReturnType<typeof userEvent.setup>, n: string) {
	await user.click(screen.getByRole("combobox", { name: "Unit *" }));
	await user.click(await screen.findByRole("option", { name: `Unit ${n}` }));
}

describe("the maintenance form's tenant picker", () => {
	it("names each trigger by its label once", () => {
		render(<Harness />);
		for (const name of ["Unit *", "Tenant *", "Vendor (optional)"]) {
			const trigger = screen.getByRole("combobox", { name });
			expect(trigger).not.toHaveAttribute("aria-labelledby");
		}
	});

	it("is disabled with a hint until a unit is chosen", () => {
		render(<Harness />);
		const tenant = screen.getByRole("combobox", { name: "Tenant *" });
		expect(tenant).toBeDisabled();
		expect(tenant).toHaveAccessibleDescription(
			"Choose the unit first; its tenants are listed here.",
		);
	});

	it("offers the tenants on the unit's active or pending leases", async () => {
		const user = userEvent.setup();
		render(<Harness />);
		await pickUnit(user, "101");
		const tenant = screen.getByRole("combobox", { name: "Tenant *" });
		expect(tenant).toBeEnabled();
		await user.click(tenant);
		expect(
			screen.getAllByRole("option").map((option) => option.textContent),
		).toEqual(["Ada Park", "Bo Lin"]);
	});

	it("picks a unit's one tenant and says when a unit has none", async () => {
		const user = userEvent.setup();
		render(<Harness />);
		await pickUnit(user, "102");
		expect(
			screen.getByRole("combobox", { name: "Tenant *" }),
		).toHaveTextContent("Cy Moss");
		await pickUnit(user, "103");
		const tenant = screen.getByRole("combobox", { name: "Tenant *" });
		expect(tenant).toHaveTextContent("Select tenant");
		expect(tenant).toHaveAccessibleDescription(
			"This unit has no tenant on an active or pending lease.",
		);
	});
});
