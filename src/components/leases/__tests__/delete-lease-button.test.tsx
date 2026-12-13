/**
 * DeleteLeaseButton: deletes only after the owner confirms, then returns to
 * the leases list; a failed delete keeps the dialog open (the mutation's own
 * toast says why).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { deleteLease, push } = vi.hoisted(() => ({
	deleteLease: { mutateAsync: vi.fn(), isPending: false },
	push: vi.fn(),
}));

vi.mock("#hooks/api/use-lease-mutations", () => ({
	useDeleteLeaseMutation: () => deleteLease,
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push }),
}));

import { DeleteLeaseButton } from "../delete-lease-button";

describe("DeleteLeaseButton", () => {
	beforeEach(() => {
		deleteLease.mutateAsync.mockReset();
		push.mockReset();
	});

	it("asks first, and keeping the lease deletes nothing", async () => {
		const user = userEvent.setup();
		render(<DeleteLeaseButton leaseId="lease-1" />);

		await user.click(screen.getByRole("button", { name: "Delete Lease" }));
		expect(screen.getByRole("alertdialog")).toHaveTextContent(
			"Delete this lease?",
		);
		await user.click(screen.getByRole("button", { name: "Keep Lease" }));

		expect(deleteLease.mutateAsync).not.toHaveBeenCalled();
		expect(push).not.toHaveBeenCalled();
	});

	it("deletes on confirm and returns to the leases list", async () => {
		deleteLease.mutateAsync.mockResolvedValue(undefined);
		const user = userEvent.setup();
		render(<DeleteLeaseButton leaseId="lease-1" />);

		await user.click(screen.getByRole("button", { name: "Delete Lease" }));
		const dialog = screen.getByRole("alertdialog");
		await user.click(
			Array.from(dialog.querySelectorAll("button")).find(
				(button) => button.textContent === "Delete Lease",
			) ?? dialog,
		);

		expect(deleteLease.mutateAsync).toHaveBeenCalledWith("lease-1");
		expect(push).toHaveBeenCalledWith("/leases");
	});

	it("stays open when the delete fails", async () => {
		deleteLease.mutateAsync.mockRejectedValue(new Error("refused"));
		const user = userEvent.setup();
		render(<DeleteLeaseButton leaseId="lease-1" />);

		await user.click(screen.getByRole("button", { name: "Delete Lease" }));
		const dialog = screen.getByRole("alertdialog");
		await user.click(
			Array.from(dialog.querySelectorAll("button")).find(
				(button) => button.textContent === "Delete Lease",
			) ?? dialog,
		);

		expect(push).not.toHaveBeenCalled();
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();
	});
});
