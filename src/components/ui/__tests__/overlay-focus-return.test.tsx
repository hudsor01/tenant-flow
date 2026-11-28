/**
 * @vitest-environment jsdom
 * QA 2026-11-28 C-01: the modal overlays return focus to their opener on close.
 *
 * Radix returns focus only to a `*Trigger` part; an overlay opened from
 * controlled state used to drop focus to <body>. DialogContent,
 * AlertDialogContent and SheetContent now record the opener when they mount
 * (useOverlayFocusReturn) and focus it again on close; a dropdown item resolves
 * to its menu's trigger, and a removed opener falls back to `returnFocusTo`.
 */

import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it } from "vitest";

import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "#components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { RouteModal } from "#components/ui/route-modal";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetTitle,
} from "#components/ui/sheet";
import { render } from "#test/utils/test-render";

function ControlledDialog() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open dialog
			</button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogTitle>Probe dialog</DialogTitle>
					<DialogDescription>Probe</DialogDescription>
					<input aria-label="Field" />
				</DialogContent>
			</Dialog>
		</>
	);
}

function ControlledSheet() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open sheet
			</button>
			<Sheet open={open} onOpenChange={setOpen}>
				<SheetContent>
					<SheetTitle>Probe sheet</SheetTitle>
					<SheetDescription>Probe</SheetDescription>
				</SheetContent>
			</Sheet>
		</>
	);
}

function MenuOpenedDialog() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger>Row actions</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem onSelect={() => setOpen(true)}>
						Edit
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogTitle>Edit record</DialogTitle>
					<DialogDescription>Probe</DialogDescription>
				</DialogContent>
			</Dialog>
		</>
	);
}

function DeletedRowConfirm({ withFallback }: { withFallback: boolean }) {
	const [open, setOpen] = useState(false);
	const [rowPresent, setRowPresent] = useState(true);
	const listRef = useRef<HTMLDivElement>(null);
	return (
		<>
			<div ref={listRef} tabIndex={-1} aria-label="Record list">
				{rowPresent && (
					<button type="button" onClick={() => setOpen(true)}>
						Delete row
					</button>
				)}
			</div>
			<AlertDialog open={open} onOpenChange={setOpen}>
				<AlertDialogContent
					{...(withFallback ? { returnFocusTo: listRef } : {})}
				>
					<AlertDialogTitle>Delete this row?</AlertDialogTitle>
					<AlertDialogDescription>Probe</AlertDialogDescription>
					<AlertDialogCancel
						onClick={() => {
							setRowPresent(false);
						}}
					>
						Confirm
					</AlertDialogCancel>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

const routeControl = { leave: () => {} };

/**
 * An intercepted route modal mounts after router.push while the page that
 * pushed it (and its button) stays mounted underneath; router.back()
 * unmounts the modal segment. The test stands in for the router: the click
 * mounts the modal, `routeControl.leave()` unmounts it.
 */
function PushedRouteModal() {
	const [onModalRoute, setOnModalRoute] = useState(false);
	routeControl.leave = () => setOnModalRoute(false);
	return (
		<>
			<button type="button" onClick={() => setOnModalRoute(true)}>
				Add tenant
			</button>
			{onModalRoute && (
				<RouteModal intent="create" accessibleTitle="Add tenant">
					<input aria-label="First name" />
				</RouteModal>
			)}
		</>
	);
}

describe("overlay focus return (C-01)", () => {
	it("returns focus to the button that pushed a route modal once the route leaves", async () => {
		const user = userEvent.setup();
		render(<PushedRouteModal />);

		const opener = screen.getByRole("button", { name: "Add tenant" });
		await user.click(opener);
		expect(screen.getByRole("dialog", { name: "Add tenant" })).toBeTruthy();

		act(() => routeControl.leave());
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(opener));
	});

	it("returns focus to the button that opened a controlled dialog", async () => {
		const user = userEvent.setup();
		render(<ControlledDialog />);

		const opener = screen.getByRole("button", { name: "Open dialog" });
		await user.click(opener);
		expect(screen.getByRole("dialog")).toBeTruthy();

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(opener));
	});

	it("returns focus to the button that opened a controlled sheet", async () => {
		const user = userEvent.setup();
		render(<ControlledSheet />);

		const opener = screen.getByRole("button", { name: "Open sheet" });
		await user.click(opener);
		await user.click(screen.getByRole("button", { name: "Close" }));

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(opener));
	});

	it("keeps returning focus to a DialogTrigger", async () => {
		const user = userEvent.setup();
		render(
			<Dialog>
				<DialogTrigger>Open with trigger</DialogTrigger>
				<DialogContent>
					<DialogTitle>Probe</DialogTitle>
					<DialogDescription>Probe</DialogDescription>
				</DialogContent>
			</Dialog>,
		);

		const trigger = screen.getByRole("button", { name: "Open with trigger" });
		await user.click(trigger);
		await user.keyboard("{Escape}");

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(trigger));
	});

	it("returns focus to the menu's trigger when a menu item opened the dialog", async () => {
		const user = userEvent.setup();
		render(<MenuOpenedDialog />);

		const menuTrigger = screen.getByRole("button", { name: "Row actions" });
		await user.click(menuTrigger);
		await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
		expect(
			await screen.findByRole("dialog", { name: "Edit record" }),
		).toBeTruthy();

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(menuTrigger));
	});

	it("falls back to returnFocusTo when the opener left the document", async () => {
		const user = userEvent.setup();
		render(<DeletedRowConfirm withFallback />);

		await user.click(screen.getByRole("button", { name: "Delete row" }));
		await user.click(screen.getByRole("button", { name: "Confirm" }));

		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(screen.queryByRole("button", { name: "Delete row" })).toBeNull();
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByLabelText("Record list")),
		);
	});

	it("leaves Radix's default when the opener left and no fallback is given", async () => {
		const user = userEvent.setup();
		render(<DeletedRowConfirm withFallback={false} />);

		await user.click(screen.getByRole("button", { name: "Delete row" }));
		await user.click(screen.getByRole("button", { name: "Confirm" }));

		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(document.body));
	});

	it("lets a caller's onCloseAutoFocus preventDefault keep control", async () => {
		const user = userEvent.setup();
		function CallerControlled() {
			const [open, setOpen] = useState(false);
			return (
				<>
					<button type="button" onClick={() => setOpen(true)}>
						Open
					</button>
					<input aria-label="Elsewhere" />
					<Dialog open={open} onOpenChange={setOpen}>
						<DialogContent
							onCloseAutoFocus={(event) => {
								event.preventDefault();
								screen.getByLabelText("Elsewhere").focus();
							}}
						>
							<DialogTitle>Probe</DialogTitle>
							<DialogDescription>Probe</DialogDescription>
						</DialogContent>
					</Dialog>
				</>
			);
		}
		render(<CallerControlled />);

		await user.click(screen.getByRole("button", { name: "Open" }));
		await user.keyboard("{Escape}");

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByLabelText("Elsewhere")),
		);
	});
});
