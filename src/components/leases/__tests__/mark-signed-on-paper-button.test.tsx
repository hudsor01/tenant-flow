/**
 * "Signed on paper" on a draft lease (dashboard audit 2026-12-12): one
 * confirmed write of lease_status "active", the edit form's own write.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";

const { mutation } = vi.hoisted(() => ({
	mutation: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperMutation: () => mutation,
}));

import {
	MarkSignedOnPaperButton,
	SIGNED_COPY_UPLOAD_ID,
} from "../mark-signed-on-paper-button";

describe("MarkSignedOnPaperButton", () => {
	beforeEach(() => {
		mutation.mutateAsync.mockReset().mockResolvedValue({});
	});

	it("asks first, then sets the lease active", async () => {
		const user = userEvent.setup();
		render(<MarkSignedOnPaperButton leaseId="lease-1" />);

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		const dialog = await screen.findByRole("alertdialog", {
			name: "Mark this lease as signed?",
		});
		expect(dialog).toHaveTextContent("records no signatures");
		expect(mutation.mutateAsync).not.toHaveBeenCalled();

		await user.click(screen.getByRole("button", { name: "Mark as signed" }));

		expect(mutation.mutateAsync).toHaveBeenCalledWith({
			id: "lease-1",
			data: { lease_status: "active" },
		});
		expect(
			await screen.findByRole("alertdialog", {
				name: "Lease marked as signed",
			}),
		).toBeInTheDocument();
	});

	it("offers the signed copy's upload after the save, through the page's Upload button", async () => {
		const upload = vi.fn();
		const user = userEvent.setup();
		render(
			<>
				<button type="button" id={SIGNED_COPY_UPLOAD_ID} onClick={upload}>
					Upload
				</button>
				<MarkSignedOnPaperButton leaseId="lease-1" />
			</>,
		);

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Mark as signed" }),
		);
		await user.click(
			await screen.findByRole("button", { name: "Upload signed copy" }),
		);

		expect(upload).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	});

	it("lets the upload wait: Not now closes without opening it", async () => {
		const upload = vi.fn();
		const user = userEvent.setup();
		render(
			<>
				<button type="button" id={SIGNED_COPY_UPLOAD_ID} onClick={upload}>
					Upload
				</button>
				<MarkSignedOnPaperButton leaseId="lease-1" />
			</>,
		);

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Mark as signed" }),
		);
		await user.click(await screen.findByRole("button", { name: "Not now" }));

		expect(upload).not.toHaveBeenCalled();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	});

	it("changes nothing when kept as a draft", async () => {
		const user = userEvent.setup();
		render(<MarkSignedOnPaperButton leaseId="lease-1" />);

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Keep as draft" }),
		);

		expect(mutation.mutateAsync).not.toHaveBeenCalled();
	});

	it("stays open after a failed save, so the owner can try again", async () => {
		mutation.mutateAsync.mockRejectedValue(new Error("nope"));
		const user = userEvent.setup();
		render(<MarkSignedOnPaperButton leaseId="lease-1" />);

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Mark as signed" }),
		);

		expect(screen.getByRole("alertdialog")).toBeInTheDocument();
	});
});
