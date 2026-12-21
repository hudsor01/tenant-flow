/**
 * @vitest-environment jsdom
 * QA 2026-11-29 F49: the new-inspection form offered active leases only, so a
 * move-in inspection could not be prepared for an upcoming lease, and with
 * none active its list held one disabled "No active leases found" item. A
 * move-in now offers draft, pending and active leases, a move-out active and
 * ended ones, each named with its status; with none to offer the picker is
 * disabled and a hint says why.
 */
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import { NewInspectionForm } from "../new-inspection-form.client";

const { createInspection, leaseListCalls, leaseRows } = vi.hoisted(() => ({
	createInspection: vi.fn(),
	leaseListCalls: [] as { statuses?: readonly string[] }[],
	leaseRows: {
		current: [] as {
			id: string;
			lease_status: string;
			unit: {
				id: string;
				unit_number: string;
				property: { id: string; name: string };
			};
		}[],
	},
}));

vi.mock("#hooks/api/use-lease", () => ({
	useLeaseList: (params: { statuses?: readonly string[] }) => {
		leaseListCalls.push(params);
		const statuses = params.statuses ?? [];
		return {
			data: {
				data: leaseRows.current.filter((row) =>
					statuses.includes(row.lease_status),
				),
			},
			isLoading: false,
			isPlaceholderData: false,
		};
	},
}));

vi.mock("#hooks/api/use-inspection-mutations", () => ({
	useCreateInspection: () => ({
		mutateAsync: createInspection,
		isPending: false,
	}),
}));

vi.mock("#hooks/use-current-user", () => ({
	useCurrentUser: () => ({ isLoading: false }),
}));

const unit = (n: string) => ({
	id: `u-${n}`,
	unit_number: n,
	property: { id: "p-1", name: "Elm Court" },
});

beforeEach(() => {
	leaseListCalls.length = 0;
	createInspection.mockReset().mockResolvedValue({});
	leaseRows.current = [
		{ id: "l-draft", lease_status: "draft", unit: unit("101") },
		{ id: "l-active", lease_status: "active", unit: unit("102") },
		{ id: "l-expired", lease_status: "expired", unit: unit("103") },
	];
});

describe("the new-inspection form's lease picker", () => {
	it("offers a move-in draft, pending and active leases, by status", async () => {
		const user = userEvent.setup();
		render(<NewInspectionForm />);
		expect(leaseListCalls.at(-1)?.statuses).toEqual([
			"draft",
			"pending_signature",
			"active",
		]);
		await user.click(screen.getByRole("combobox", { name: "Lease" }));
		expect(
			screen.getAllByRole("option").map((option) => option.textContent),
		).toEqual([
			"Elm Court — Unit 101 (Draft)",
			"Elm Court — Unit 102 (Active)",
		]);
	});

	it("offers a move-out active and ended leases", async () => {
		const user = userEvent.setup();
		render(<NewInspectionForm />);
		await user.click(screen.getByRole("combobox", { name: "Inspection type" }));
		await user.click(screen.getByRole("option", { name: "Move-Out" }));
		expect(leaseListCalls.at(-1)?.statuses).toEqual([
			"active",
			"ended",
			"terminated",
			"expired",
		]);
		await user.click(screen.getByRole("combobox", { name: "Lease" }));
		expect(
			screen.getAllByRole("option").map((option) => option.textContent),
		).toEqual([
			"Elm Court — Unit 102 (Active)",
			"Elm Court — Unit 103 (Expired)",
		]);
	});

	it("is disabled with a hint when no lease can be inspected", () => {
		leaseRows.current = [];
		render(<NewInspectionForm />);
		const lease = screen.getByRole("combobox", { name: "Lease" });
		expect(lease).toBeDisabled();
		expect(lease).toHaveAccessibleDescription(
			"No draft, pending or active lease to inspect. Add a lease first.",
		);
	});
});

describe("the new-inspection form's scheduled date (fix list P3 UX-12)", () => {
	it("refuses a wrong year under the field, then creates with a real one", async () => {
		const user = userEvent.setup();
		const { container } = render(<NewInspectionForm />);
		await user.click(screen.getByRole("combobox", { name: "Lease" }));
		await user.click(screen.getByRole("option", { name: /Unit 102/ }));
		const date = screen.getByLabelText("Scheduled date (optional)");
		const form = container.querySelector("form");
		if (!form) throw new Error("no form");

		fireEvent.change(date, { target: { value: "2126-07-01" } });
		expect(
			screen.getByText("Enter a year from 1900 to 2100."),
		).toBeInTheDocument();
		// Past the browser's own check, which a submit event skips.
		fireEvent.submit(form);
		expect(createInspection).not.toHaveBeenCalled();

		fireEvent.change(date, { target: { value: "2026-07-01" } });
		await user.click(screen.getByRole("button", { name: "Create Inspection" }));
		expect(createInspection).toHaveBeenCalledWith(
			expect.objectContaining({ scheduled_date: "2026-07-01" }),
		);
	});
});
