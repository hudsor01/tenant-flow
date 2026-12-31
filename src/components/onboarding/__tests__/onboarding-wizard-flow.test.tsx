/**
 * The setup wizard end to end: name, property, unit, tenant and lease, then
 * the rent roll. Each save's payload is what the owner typed.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import { expectNavigation } from "#test/utils/expect-navigation";
import { render } from "#test/utils/test-render";

const mocks = vi.hoisted(() => ({
	createProperty: vi.fn(),
	createUnit: vi.fn(),
	recordTenancy: vi.fn(),
	updateProfile: vi.fn(),
	complete: vi.fn(),
	profile: {
		first_name: null as string | null,
		last_name: null as string | null,
		email: "owner@example.com",
		phone: "5125550100" as string | null,
	},
}));

vi.mock("../use-onboarding", () => ({
	useOnboarding: () => ({
		showWizard: true,
		isLoading: false,
		completeOnboarding: mocks.complete,
		skipOnboarding: vi.fn(),
	}),
}));
vi.mock("#hooks/api/use-profile", () => ({
	useProfile: () => ({ data: mocks.profile }),
}));
vi.mock("#hooks/api/use-profile-mutations", () => ({
	useUpdateProfileMutation: () => ({ mutate: mocks.updateProfile }),
}));
vi.mock("#hooks/api/use-property-mutations", () => ({
	useCreatePropertyMutation: () => ({
		mutate: mocks.createProperty,
		isPending: false,
	}),
}));
vi.mock("#hooks/api/use-unit", () => ({
	useCreateUnitMutation: () => ({
		mutateAsync: mocks.createUnit,
		isPending: false,
	}),
}));
vi.mock("#hooks/api/use-onboarding-mutations", () => ({
	useRecordTenancyMutation: () => ({
		mutateAsync: mocks.recordTenancy,
		isPending: false,
	}),
}));

import { OnboardingWizard } from "../onboarding-wizard";

const type = (label: string | RegExp, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) =>
	fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
	mocks.profile.first_name = null;
	mocks.createProperty
		.mockReset()
		.mockImplementation((_data, { onSuccess }) => onSuccess({ id: "prop-1" }));
	mocks.createUnit
		.mockReset()
		.mockResolvedValue({ id: "unit-1", rent_amount: 1500 });
	mocks.recordTenancy
		.mockReset()
		.mockResolvedValue({ leaseId: "lease-1", tracked: true, paid: null });
	mocks.updateProfile.mockReset();
	mocks.complete.mockReset();
});

function addProperty() {
	click("Get Started");
	type("Property Name", "Maple House");
	type("Street Address", "1 Maple St");
	type("City", "Austin");
	type("State", "tx");
	type("ZIP", "78701");
	click("Save property");
}

async function addUnit() {
	type("Monthly rent ($)", "1500");
	type(/^Bedrooms/, "3");
	type(/^Bathrooms/, "1.5");
	click("Save unit");
	await screen.findByText("Who lives there now?");
}

describe("the setup wizard", () => {
	it("takes an owner from their name to their rent roll", async () => {
		render(<OnboardingWizard />);
		type("Your first name", "Sam");
		type("Last name", "Reed");
		addProperty();
		expect(mocks.updateProfile).toHaveBeenCalledWith({
			first_name: "Sam",
			last_name: "Reed",
			email: "owner@example.com",
			phone: "5125550100",
		});
		expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
		// A house already has its one unit's name.
		expect(screen.getByLabelText("Unit number or name")).toHaveValue(
			"Main House",
		);

		await addUnit();
		expect(mocks.createUnit).toHaveBeenCalledWith({
			property_id: "prop-1",
			unit_number: "Main House",
			rent_amount: 1500,
			bedrooms: 3,
			bathrooms: 1.5,
			rent_currency: "USD",
			rent_period: "monthly",
			status: "available",
		});

		type("First name", "Ana");
		type("Last name", "Diaz");
		type(/^Email/, "ana@example.com");
		type("Lease start date", "2024-03-01");
		expect(screen.getByLabelText("Monthly rent ($)")).toHaveValue("1500");
		// This month's rent is on the ledger, so the wizard asks about it.
		expect(screen.getByText(/Have you received .+'s rent\?/)).toBeVisible();
		click("Save tenant and lease");

		const link = await screen.findByRole("link", {
			name: "See your rent roll",
		});
		expect(link).toHaveAttribute("href", "/rent-roll");
		expect(mocks.recordTenancy).toHaveBeenCalledWith(
			expect.objectContaining({
				unitId: "unit-1",
				tenant: {
					firstName: "Ana",
					lastName: "Diaz",
					email: "ana@example.com",
				},
				startDate: "2024-03-01",
				rentAmount: 1500,
				paymentDay: 1,
				payment: null,
			}),
		);
	});

	it("does not ask for a name the account has, or save an empty one", () => {
		mocks.profile.first_name = "Sam";
		const { unmount } = render(<OnboardingWizard />);
		expect(screen.queryByLabelText("Your first name")).toBeNull();
		unmount();

		mocks.profile.first_name = null;
		render(<OnboardingWizard />);
		click("Get Started");
		expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
		expect(mocks.updateProfile).not.toHaveBeenCalled();
	});

	it("shows the sample rent roll before anything is typed", () => {
		render(<OnboardingWizard />);
		expect(
			screen.getByRole("link", { name: "See a sample first" }),
		).toHaveAttribute("href", "/rent-roll/sample");
	});

	it("offers the spreadsheet import, and closes for it", async () => {
		render(<OnboardingWizard />);
		const link = screen.getByRole("link", { name: "Import a spreadsheet" });
		expect(link).toHaveAttribute("href", "/import");
		const followed = expectNavigation();
		fireEvent.click(link);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(followed).toHaveLength(1);
	});

	it("offers the lease form when the unit is vacant", async () => {
		render(<OnboardingWizard />);
		addProperty();
		await addUnit();
		click("Skip");
		expect(screen.getByRole("link", { name: "Add a lease" })).toHaveAttribute(
			"href",
			"/leases/new?property=prop-1&unit=unit-1",
		);
		expect(mocks.recordTenancy).not.toHaveBeenCalled();
	});

	it("keeps an incomplete unit, and a lease that starts later, unsaved", async () => {
		render(<OnboardingWizard />);
		addProperty();
		click("Save unit");
		expect(await screen.findByText("Monthly rent is required")).toBeVisible();
		expect(mocks.createUnit).not.toHaveBeenCalled();

		await addUnit();
		type("First name", "Ana");
		type("Last name", "Diaz");
		type(/^Email/, "ana@example.com");
		const tomorrow = new Date();
		tomorrow.setDate(tomorrow.getDate() + 1);
		type("Lease start date", formatLocalYmd(tomorrow));
		click("Save tenant and lease");
		expect(
			await screen.findByText("Choose today or an earlier date."),
		).toBeVisible();
		expect(mocks.recordTenancy).not.toHaveBeenCalled();
	});

	it("needs neither the room counts nor the tenant's email", async () => {
		render(<OnboardingWizard />);
		addProperty();
		type("Monthly rent ($)", "1500");
		click("Save unit");
		await screen.findByText("Who lives there now?");
		// Blank is saved as unknown, not as zero rooms.
		expect(mocks.createUnit).toHaveBeenCalledWith(
			expect.objectContaining({ bedrooms: null, bathrooms: null }),
		);

		type("First name", "Ana");
		type("Last name", "Diaz");
		type("Lease start date", "2024-03-01");
		type(/^Email/, "not an email");
		click("Save tenant and lease");
		expect(
			await screen.findByText("Enter a valid email address"),
		).toBeVisible();
		expect(mocks.recordTenancy).not.toHaveBeenCalled();

		type(/^Email/, "");
		click("Save tenant and lease");
		await screen.findByRole("link", { name: "See your rent roll" });
		expect(mocks.recordTenancy).toHaveBeenCalledWith(
			expect.objectContaining({
				tenant: { firstName: "Ana", lastName: "Diaz", email: null },
			}),
		);
	});

	it("stays on the step when a save fails", async () => {
		mocks.createUnit.mockRejectedValue(new Error("down"));
		render(<OnboardingWizard />);
		addProperty();
		type("Monthly rent ($)", "1500");
		type(/^Bedrooms/, "3");
		click("Save unit");
		await waitFor(() => expect(mocks.createUnit).toHaveBeenCalled());
		expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
	});
});
