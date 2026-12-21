import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PersonalInfoSection } from "#components/profiles/owner/personal-info-section";

const baseProps = {
	profile: {
		email: "owner@example.com",
		phone: "(555) 123-4567",
		full_name: "Jane Doe",
		is_admin: false,
	},
	subscriptionStatus: "active",
	isEditing: true,
	isPending: false,
	formData: {
		first_name: "Jane",
		last_name: "Doe",
		phone: "(555) 123-4567",
	},
	onEditClick: () => {},
	onCancelEdit: () => {},
	onSaveProfile: () => {},
	onFormChange: () => {},
};

describe("A11Y-01: owner PersonalInfoSection programmatic labels", () => {
	// Every edit-mode input must resolve via its visible <Label htmlFor> ↔
	// <Input id> association. getByLabelText / getByRole({ name }) ONLY match
	// when the label is programmatically associated with the control — this is
	// the deterministic local equivalent of the axe "label" rule.
	it("associates a label with every editable input", () => {
		const { getByLabelText, getByRole } = render(
			<PersonalInfoSection {...baseProps} />,
		);

		// First / Last name + phone are editable textboxes.
		const firstName = getByLabelText("First Name");
		expect(firstName).toBeInstanceOf(HTMLInputElement);
		expect((firstName as HTMLInputElement).value).toBe("Jane");

		const lastName = getByLabelText("Last Name");
		expect(lastName).toBeInstanceOf(HTMLInputElement);
		expect((lastName as HTMLInputElement).value).toBe("Doe");

		const phone = getByLabelText("Phone Number");
		expect(phone).toBeInstanceOf(HTMLInputElement);
		expect((phone as HTMLInputElement).type).toBe("tel");

		// Email is a disabled (read-only) input — disabled inputs are not in the
		// "textbox" role tree, so assert the label association directly.
		const email = getByLabelText("Email Address");
		expect(email).toBeInstanceOf(HTMLInputElement);
		expect((email as HTMLInputElement).value).toBe("owner@example.com");

		// Accessible-name proof via the role tree for the enabled controls.
		expect(getByRole("textbox", { name: "First Name" })).toBe(firstName);
		expect(getByRole("textbox", { name: "Last Name" })).toBe(lastName);
		expect(getByRole("textbox", { name: "Phone Number" })).toBe(phone);
	});
});

// Fix list 2026-12 UX-10: the saved phone showed as typed.
describe("PersonalInfoSection phone", () => {
	it.each([
		["9405550126", "(940) 555-0126"],
		["+19405550126", "(940) 555-0126"],
		["+44 20 7946 0958", "+44 20 7946 0958"],
		[null, "Not set"],
	])("shows a saved %j as %s", (phone, shown) => {
		render(
			<PersonalInfoSection
				{...baseProps}
				isEditing={false}
				profile={{ ...baseProps.profile, phone }}
			/>,
		);
		expect(screen.getByText(shown)).toBeInTheDocument();
	});

	it("edits the phone as it is stored", () => {
		render(
			<PersonalInfoSection
				{...baseProps}
				formData={{ ...baseProps.formData, phone: "9405550126" }}
			/>,
		);
		expect(screen.getByLabelText("Phone Number")).toHaveValue("9405550126");
	});
});

describe("PersonalInfoSection plan status (QA 2026-11-28 B-01)", () => {
	const viewProps = { ...baseProps, isEditing: false };

	it.each([
		["active", "Active", "text-success-text"],
		["trialing", "Trial", "text-info-text"],
		["past_due", "Past Due", "text-warning-text"],
		["expired", "Trial Expired", "text-destructive-text"],
		["canceled", "Canceled", "text-destructive-text"],
		[null, "No Subscription", "text-muted-foreground"],
	])(
		"shows subscription status %j as Billing labels it",
		(status, label, tone) => {
			render(
				<PersonalInfoSection {...viewProps} subscriptionStatus={status} />,
			);
			expect(screen.getByText("Plan Status")).toBeInTheDocument();
			const value = screen.getByText(label);
			expect(value).toHaveClass(tone);
			expect(screen.queryByText("Account Status")).not.toBeInTheDocument();
		},
	);

	it("says Admin for an admin, whatever the subscription", () => {
		render(
			<PersonalInfoSection
				{...viewProps}
				profile={{ ...viewProps.profile, is_admin: true }}
				subscriptionStatus="expired"
			/>,
		);
		expect(screen.getByText("Admin")).toBeInTheDocument();
		expect(screen.queryByText("Trial Expired")).not.toBeInTheDocument();
	});

	it("shows no status while the subscription loads", () => {
		render(
			<PersonalInfoSection {...viewProps} subscriptionStatus={undefined} />,
		);
		expect(screen.getByText("Plan Status")).toBeInTheDocument();
		expect(screen.queryByText("No Subscription")).not.toBeInTheDocument();
		expect(screen.queryByText("Active")).not.toBeInTheDocument();
	});
});
