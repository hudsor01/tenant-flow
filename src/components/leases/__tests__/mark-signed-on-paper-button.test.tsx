/**
 * "Signed on paper" on a draft lease (dashboard audit 2026-12-12): one
 * confirmed write that activates the draft (leaseMutations.markSignedOnPaper),
 * then an optional upload of the signed copy.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";

const { mutation, logError } = vi.hoisted(() => ({
	mutation: { mutateAsync: vi.fn(), isPending: false },
	logError: vi.fn(),
}));

vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ error: logError, info: vi.fn(), warn: vi.fn() }),
}));

vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperMutation: () => mutation,
}));

import { MarkSignedOnPaperButton } from "../mark-signed-on-paper-button";

function button(upload: () => void = vi.fn()) {
	return (
		<MarkSignedOnPaperButton
			leaseId="lease-1"
			showTrigger
			onUploadSignedCopy={upload}
			onFocusAfterClose={vi.fn()}
		/>
	);
}

describe("MarkSignedOnPaperButton", () => {
	beforeEach(() => {
		mutation.mutateAsync.mockReset().mockResolvedValue({});
		logError.mockReset();
	});

	it("asks first, then sets the lease active", async () => {
		const user = userEvent.setup();
		render(button());

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		const dialog = await screen.findByRole("alertdialog", {
			name: "Mark this lease as signed?",
		});
		expect(dialog).toHaveTextContent("records no signatures");
		expect(dialog).toHaveTextContent(
			"It becomes Active and counts toward your scheduled rent.",
		);
		expect(mutation.mutateAsync).not.toHaveBeenCalled();

		await user.click(screen.getByRole("button", { name: "Mark as signed" }));

		expect(mutation.mutateAsync).toHaveBeenCalledWith("lease-1");
		expect(
			await screen.findByRole("alertdialog", {
				name: "Lease marked as signed",
			}),
		).toBeInTheDocument();
	});

	it("offers the signed copy's upload after the save, through the host's callback", async () => {
		const upload = vi.fn();
		const user = userEvent.setup();
		render(button(upload));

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
		render(button(upload));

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
		render(button());

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Keep as draft" }),
		);

		expect(mutation.mutateAsync).not.toHaveBeenCalled();
	});

	it("stays on the confirm step after a failed save, so the owner can try again", async () => {
		const failure = new Error("nope");
		let rejectSave: (error: Error) => void = () => undefined;
		mutation.mutateAsync.mockImplementation(
			() =>
				new Promise((_, reject) => {
					rejectSave = reject;
				}),
		);
		const user = userEvent.setup();
		render(button());

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Mark as signed" }),
		);
		expect(mutation.mutateAsync).toHaveBeenCalledTimes(1);

		rejectSave(failure);
		// The catch has run once the failure is logged.
		await waitFor(() =>
			expect(logError).toHaveBeenCalledWith("Mark signed on paper failed", {
				error: "nope",
			}),
		);

		expect(
			screen.getByRole("alertdialog", { name: "Mark this lease as signed?" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("alertdialog", { name: "Lease marked as signed" }),
		).toBeNull();
		expect(
			screen.getByRole("button", { name: "Mark as signed" }),
		).toBeEnabled();
	});
});
