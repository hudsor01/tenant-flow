/**
 * "Signed on paper" on a draft lease (dashboard audit 2026-12-12): one
 * confirmed write that activates the draft (leaseMutations.markSignedOnPaper),
 * then one toast whose action is the optional upload of the signed copy (fix
 * list 2026-12 UX-4: a second dialog opened after every save). The Toaster is
 * the real one, so the action clicked is the button an owner clicks.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "#components/ui/sonner";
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

function button(upload: () => void = vi.fn(), focus: () => void = vi.fn()) {
	return (
		<>
			<MarkSignedOnPaperButton
				leaseId="lease-1"
				showTrigger
				onUploadSignedCopy={upload}
				onFocusAfterClose={focus}
			/>
			<Toaster />
		</>
	);
}

/** The result toast, once the save has landed. */
async function signedToast(): Promise<HTMLElement> {
	const title = await screen.findByText("Lease marked as signed");
	const item = title.closest<HTMLElement>("[data-sonner-toast]");
	if (!item) throw new Error("the result is not a toast");
	return item;
}

async function markSigned(user: ReturnType<typeof userEvent.setup>) {
	await user.click(screen.getByRole("button", { name: "Signed on paper" }));
	await user.click(
		await screen.findByRole("button", { name: "Mark as signed" }),
	);
}

describe("MarkSignedOnPaperButton", () => {
	beforeEach(() => {
		mutation.mutateAsync.mockReset().mockResolvedValue({});
		logError.mockReset();
	});

	afterEach(async () => {
		act(() => {
			toast.dismiss();
		});
		await waitFor(() =>
			expect(document.querySelectorAll("[data-sonner-toast]")).toHaveLength(0),
		);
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
		expect(await signedToast()).toHaveTextContent(
			"It's Active now. Keep the signed copy with the lease, now or later from Documents.",
		);
	});

	it("says the result in a toast, not a second dialog (UX-4)", async () => {
		const upload = vi.fn();
		const focus = vi.fn();
		const user = userEvent.setup();
		render(button(upload, focus));

		await markSigned(user);
		const item = await signedToast();

		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(screen.queryByRole("button", { name: "Not now" })).toBeNull();
		expect(
			within(item).getByRole("button", { name: "Upload signed copy" }),
		).toBeVisible();
		// Nothing opens the picker until the owner asks for it.
		expect(upload).not.toHaveBeenCalled();
		// The trigger goes with the draft status: focus is the host's to place.
		await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
	});

	it("opens the host's picker from the toast's Upload signed copy", async () => {
		const upload = vi.fn();
		const user = userEvent.setup();
		render(button(upload));

		await markSigned(user);
		await user.click(
			within(await signedToast()).getByRole("button", {
				name: "Upload signed copy",
			}),
		);

		expect(upload).toHaveBeenCalledTimes(1);
	});

	it("takes its toast away with the page whose picker the action opens", async () => {
		const user = userEvent.setup();
		const { rerender } = render(button());

		await markSigned(user);
		await signedToast();

		// The same Toaster stays mounted: only the button's page goes.
		rerender(
			<>
				{null}
				<Toaster />
			</>,
		);
		await waitFor(() =>
			expect(screen.queryByText("Lease marked as signed")).toBeNull(),
		);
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
		expect(screen.queryByText("Lease marked as signed")).toBeNull();
		expect(
			screen.getByRole("button", { name: "Mark as signed" }),
		).toBeEnabled();
	});
});
