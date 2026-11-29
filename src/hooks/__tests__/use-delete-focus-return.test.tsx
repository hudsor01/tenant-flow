/**
 * Where focus lands after a delete confirmation closes (QA 2026-11-28 C-01).
 *
 * A confirmed delete focuses the list region; Cancel returns to the opener.
 * Deleting the list's last row swaps the region for the empty state on pages
 * that render the empty state in its place, so the region goes while it holds
 * focus: focus then moves to the empty state's primary action instead of
 * dropping to <body>. The region goes in two ways, both covered: its element
 * leaves the document (a different tag in its place), or React reuses the
 * element for the empty state (the same tag in the same place) and the ref
 * lets go of it while focus stays on the now plain element.
 *
 * The list's refetch is the test's rerender, after the confirmation has
 * closed and focus has reached the region, as it lands in the app.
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

interface DeleteListProps {
	rows: string[];
	withEmptyState?: boolean;
	/** The empty state's wrapper: "div" reuses the region's element. */
	emptyAs?: "div" | "section";
}

function DeleteList({
	rows,
	withEmptyState = true,
	emptyAs = "section",
}: DeleteListProps) {
	const [toDelete, setToDelete] = useState<string | null>(null);
	const regionRef = useRef<HTMLDivElement>(null);
	const emptyActionRef = useRef<HTMLButtonElement>(null);
	const deleteFocus = useDeleteFocusReturn(
		regionRef,
		withEmptyState ? emptyActionRef : undefined,
	);
	const EmptyWrapper = emptyAs;

	return (
		<>
			{rows.length === 0 ? (
				<EmptyWrapper>
					<p>No rows yet</p>
					<button ref={emptyActionRef} type="button">
						Add your first row
					</button>
				</EmptyWrapper>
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
						<AlertDialogAction
							onClick={() => {
								deleteFocus.markConfirmed();
								setToDelete(null);
							}}
						>
							Delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

async function answer(
	user: ReturnType<typeof userEvent.setup>,
	row: string,
	choice: "Delete" | "Cancel",
) {
	await user.click(screen.getByRole("button", { name: `Delete ${row}` }));
	const dialog = await screen.findByRole("alertdialog");
	await user.click(screen.getByRole("button", { name: choice }));
	await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

async function confirmedFocusOnRegion() {
	await waitFor(() =>
		expect(document.activeElement).toBe(
			screen.getByRole("region", { name: "Rows" }),
		),
	);
}

describe("useDeleteFocusReturn", () => {
	it("focuses the list region after a confirmed delete that leaves rows", async () => {
		const user = userEvent.setup();
		const { rerender } = render(<DeleteList rows={["a", "b"]} />);
		await answer(user, "a", "Delete");
		await confirmedFocusOnRegion();
		rerender(<DeleteList rows={["b"]} />);
		await confirmedFocusOnRegion();
	});

	it("returns focus to the opener on Cancel", async () => {
		const user = userEvent.setup();
		render(<DeleteList rows={["a", "b"]} />);
		await answer(user, "a", "Cancel");
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("button", { name: "Delete a" }),
			),
		);
	});

	it.each([
		["leaves the document", "section"],
		["is reused for the empty state", "div"],
	] as const)(
		"moves focus to the empty state's action when the last row's region %s",
		async (_, emptyAs) => {
			const user = userEvent.setup();
			const { rerender } = render(
				<DeleteList rows={["a"]} emptyAs={emptyAs} />,
			);
			await answer(user, "a", "Delete");
			await confirmedFocusOnRegion();
			rerender(<DeleteList rows={[]} emptyAs={emptyAs} />);
			await waitFor(() =>
				expect(document.activeElement).toBe(
					screen.getByRole("button", { name: "Add your first row" }),
				),
			);
		},
	);

	it("focuses the empty state's action when the list emptied before the close", async () => {
		const user = userEvent.setup();
		const { rerender } = render(<DeleteList rows={["a"]} />);
		await user.click(screen.getByRole("button", { name: "Delete a" }));
		await screen.findByRole("alertdialog");
		rerender(<DeleteList rows={[]} />);
		await user.click(screen.getByRole("button", { name: "Delete" }));
		await waitFor(() =>
			expect(document.activeElement).toBe(
				screen.getByRole("button", { name: "Add your first row" }),
			),
		);
	});

	it("leaves focus alone once the user has moved it elsewhere", async () => {
		const user = userEvent.setup();
		const page = (rows: string[]) => (
			<>
				<DeleteList rows={rows} />
				<button type="button">Elsewhere</button>
			</>
		);
		const { rerender } = render(page(["a"]));
		await answer(user, "a", "Delete");
		await confirmedFocusOnRegion();
		const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
		elsewhere.focus();
		rerender(page([]));
		await screen.findByRole("button", { name: "Add your first row" });
		expect(document.activeElement).toBe(elsewhere);
	});

	it("without an empty-state target, leaves the last row's delete to the primitive", async () => {
		const user = userEvent.setup();
		const { rerender } = render(
			<DeleteList rows={["a"]} withEmptyState={false} />,
		);
		await answer(user, "a", "Delete");
		await confirmedFocusOnRegion();
		rerender(<DeleteList rows={[]} withEmptyState={false} />);
		await screen.findByRole("button", { name: "Add your first row" });
		expect(document.activeElement).not.toBe(
			screen.getByRole("button", { name: "Add your first row" }),
		);
	});
});
