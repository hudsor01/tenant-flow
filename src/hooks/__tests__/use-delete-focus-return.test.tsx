/**
 * Where focus lands after a delete confirmation closes (QA 2026-11-28 C-01).
 *
 * A confirmed delete focuses the list region; Cancel returns to the opener.
 * Deleting the list's last row swaps the region for the empty state on pages
 * that render the empty state in its place, so the region leaves the document
 * holding focus: focus then moves to the empty state's primary action instead
 * of dropping to <body>.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";
import { useDeleteFocusReturn } from "../use-delete-focus-return";

function DeleteList({
	initial,
	withEmptyState = true,
}: {
	initial: string[];
	withEmptyState?: boolean;
}) {
	const [rows, setRows] = useState(initial);
	const [toDelete, setToDelete] = useState<string | null>(null);
	const regionRef = useRef<HTMLDivElement>(null);
	const emptyActionRef = useRef<HTMLButtonElement>(null);
	const deleteFocus = useDeleteFocusReturn(
		regionRef,
		withEmptyState ? emptyActionRef : undefined,
	);

	const confirm = () => {
		const id = toDelete;
		deleteFocus.markConfirmed();
		setToDelete(null);
		// The list refetches after the confirmation has closed.
		setTimeout(() => setRows((current) => current.filter((r) => r !== id)), 0);
	};

	return (
		<>
			{rows.length === 0 ? (
				<div>
					<p>No rows yet</p>
					<button ref={emptyActionRef} type="button">
						Add your first row
					</button>
				</div>
			) : (
				<div ref={regionRef} role="region" aria-label="Rows" tabIndex={-1}>
					{rows.map((row) => (
						<button key={row} type="button" onClick={() => setToDelete(row)}>
							Delete {row}
						</button>
					))}
				</div>
			)}
			<AlertDialog
				open={toDelete !== null}
				onOpenChange={(open) => !open && setToDelete(null)}
			>
				<AlertDialogContent {...deleteFocus.contentProps}>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete {toDelete}?</AlertDialogTitle>
						<AlertDialogDescription>It leaves the list.</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction onClick={confirm}>Delete</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

async function deleteRow(
	user: ReturnType<typeof userEvent.setup>,
	row: string,
	choice: "Delete" | "Cancel",
) {
	await user.click(screen.getByRole("button", { name: `Delete ${row}` }));
	const dialog = await screen.findByRole("alertdialog");
	await user.click(screen.getByRole("button", { name: choice }));
	await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

describe("useDeleteFocusReturn", () => {
	it("focuses the list region after a confirmed delete that leaves rows", async () => {
		const user = userEvent.setup();
		render(<DeleteList initial={["a", "b"]} />);
		await deleteRow(user, "a", "Delete");
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Delete a" })).toBeNull(),
		);
		expect(document.activeElement).toBe(
			screen.getByRole("region", { name: "Rows" }),
		);
	});

	it("returns focus to the opener on Cancel", async () => {
		const user = userEvent.setup();
		render(<DeleteList initial={["a", "b"]} />);
		await deleteRow(user, "a", "Cancel");
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("button", { name: "Delete a" }),
			),
		);
	});

	it("moves focus to the empty state's action when the last row is deleted", async () => {
		const user = userEvent.setup();
		render(<DeleteList initial={["a"]} />);
		await deleteRow(user, "a", "Delete");
		const action = await screen.findByRole("button", {
			name: "Add your first row",
		});
		await waitFor(() => expect(document.activeElement).toBe(action));
	});

	it("leaves focus alone once the user has moved it elsewhere", async () => {
		const user = userEvent.setup();
		render(
			<>
				<DeleteList initial={["a"]} />
				<button type="button">Elsewhere</button>
			</>,
		);
		await user.click(screen.getByRole("button", { name: "Delete a" }));
		await screen.findByRole("alertdialog");
		await user.click(screen.getByRole("button", { name: "Delete" }));
		// Focus moves on before the list refetches.
		screen.getByRole("button", { name: "Elsewhere" }).focus();
		await screen.findByRole("button", { name: "Add your first row" });
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "Elsewhere" }),
		);
	});

	it("without an empty-state target, keeps the region behaviour", async () => {
		const user = userEvent.setup();
		render(<DeleteList initial={["a", "b"]} withEmptyState={false} />);
		await deleteRow(user, "b", "Delete");
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: "Delete b" })).toBeNull(),
		);
		expect(document.activeElement).toBe(
			screen.getByRole("region", { name: "Rows" }),
		);
	});
});
