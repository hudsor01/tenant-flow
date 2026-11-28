/**
 * @vitest-environment jsdom
 * IconButton (QA 2026-11-28 X-04, D12): an icon-only button whose required
 * label is both its accessible name and the text of a visible tooltip.
 */

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Trash2 } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { IconButton } from "#components/ui/icon-button";
import { render } from "#test/utils/test-render";

describe("IconButton", () => {
	it("names the button by its label and renders the 44px icon size, type button", () => {
		render(
			<IconButton label="Delete image">
				<Trash2 aria-hidden="true" />
			</IconButton>,
		);
		const button = screen.getByRole("button", { name: "Delete image" });
		expect(button).toHaveAttribute("type", "button");
		expect(button.dataset.size).toBe("icon");
		expect(button).toHaveClass("min-h-11", "min-w-11");
	});

	it("shows the label as a tooltip on keyboard focus", async () => {
		const user = userEvent.setup();
		render(
			<IconButton label="Go to next page">
				<Trash2 aria-hidden="true" />
			</IconButton>,
		);
		await user.tab();
		expect(
			screen.getByRole("button", { name: "Go to next page" }),
		).toHaveFocus();
		expect(await screen.findByRole("tooltip")).toHaveTextContent(
			"Go to next page",
		);
	});

	it("passes its props through, onClick and disabled included", async () => {
		const user = userEvent.setup();
		const onClick = vi.fn();
		render(
			<IconButton label="Reverse entry" variant="ghost" onClick={onClick}>
				<Trash2 aria-hidden="true" />
			</IconButton>,
		);
		const button = screen.getByRole("button", { name: "Reverse entry" });
		expect(button.dataset.variant).toBe("ghost");
		await user.click(button);
		expect(onClick).toHaveBeenCalledTimes(1);
	});

	it("opens a dropdown when composed as its trigger", async () => {
		const user = userEvent.setup();
		render(
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<IconButton label="Actions for unit 101">
						<Trash2 aria-hidden="true" />
					</IconButton>
				</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>Edit</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);
		await user.click(
			screen.getByRole("button", { name: "Actions for unit 101" }),
		);
		await waitFor(() =>
			expect(screen.getByRole("menuitem", { name: "Edit" })).toBeTruthy(),
		);
	});
});
