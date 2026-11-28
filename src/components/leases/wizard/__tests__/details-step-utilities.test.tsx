/**
 * B-06: a utility is either included in rent or the tenant's responsibility.
 * The details step moves a utility between the lists instead of letting it sit
 * in both, and the step schema rejects an overlap that reaches it anyway.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { leaseDetailsStepSchema } from "#lib/validation/lease-wizard.schemas";
import { DetailsStep } from "../details-step";
import { mapStepErrors } from "../wizard-step-errors";

describe("DetailsStep utilities", () => {
	it("checking a tenant utility removes it from Included in Rent", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<DetailsStep
				data={{
					utilities_included: ["electricity", "water"],
					tenant_responsible_utilities: [],
				}}
				onChange={onChange}
			/>,
		);

		const tenantBox = document.getElementById("tenant-electricity");
		if (!tenantBox) throw new Error("no tenant electricity checkbox");
		await user.click(tenantBox);

		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				utilities_included: ["water"],
				tenant_responsible_utilities: ["electricity"],
			}),
		);
	});

	it("checking an included utility removes it from Tenant Responsible", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<DetailsStep
				data={{
					utilities_included: [],
					tenant_responsible_utilities: ["electricity"],
				}}
				onChange={onChange}
			/>,
		);

		const includedBox = document.getElementById("included-electricity");
		if (!includedBox) throw new Error("no included electricity checkbox");
		await user.click(includedBox);

		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				utilities_included: ["electricity"],
				tenant_responsible_utilities: [],
			}),
		);
	});

	it("unchecking leaves the other list alone", async () => {
		const user = userEvent.setup();
		const onChange = vi.fn();
		render(
			<DetailsStep
				data={{
					utilities_included: ["electricity"],
					tenant_responsible_utilities: ["water"],
				}}
				onChange={onChange}
			/>,
		);

		const includedBox = document.getElementById("included-electricity");
		if (!includedBox) throw new Error("no included electricity checkbox");
		await user.click(includedBox);

		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				utilities_included: [],
				tenant_responsible_utilities: ["water"],
			}),
		);
	});

	it("shows the overlap error under Tenant Responsible", () => {
		render(
			<DetailsStep
				data={{}}
				onChange={vi.fn()}
				errors={{ tenant_responsible_utilities: "overlap message" }}
			/>,
		);
		expect(screen.getByText("overlap message")).toBeInTheDocument();
	});
});

describe("leaseDetailsStepSchema utilities", () => {
	it("rejects a utility in both lists, on the tenant list", () => {
		const result = leaseDetailsStepSchema.safeParse({
			utilities_included: ["electricity"],
			tenant_responsible_utilities: ["electricity"],
		});
		expect(result.success).toBe(false);
		if (result.success) return;
		expect(mapStepErrors(result.error)).toEqual({
			tenant_responsible_utilities:
				"A utility is either included in rent or the tenant's, not both",
		});
	});

	it("accepts disjoint lists", () => {
		expect(
			leaseDetailsStepSchema.safeParse({
				utilities_included: ["electricity"],
				tenant_responsible_utilities: ["water"],
			}).success,
		).toBe(true);
	});
});
