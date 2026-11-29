/**
 * @vitest-environment jsdom
 * QA 2026-11-28 S-06 (D10): one focus style. The dialog and sheet close
 * buttons kept upstream's 2px ring offset 2px on any focus; they draw the
 * primitives' 3px ring-ring ring on focus-visible, as Button and Input do.
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "#components/ui/dialog";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetTitle,
} from "#components/ui/sheet";

function expectPrimitiveRing(button: HTMLElement) {
	expect(button).toHaveClass(
		"outline-none",
		"focus-visible:ring-ring",
		"focus-visible:ring-[3px]",
	);
	expect(button.className).not.toMatch(/ring-offset|focus:ring-2/);
}

describe("overlay close buttons", () => {
	it("the dialog's close draws the 3px ring-ring focus ring", () => {
		render(
			<Dialog open>
				<DialogContent>
					<DialogTitle>Title</DialogTitle>
					<DialogDescription>Body</DialogDescription>
				</DialogContent>
			</Dialog>,
		);
		expectPrimitiveRing(screen.getByRole("button", { name: "Close" }));
	});

	it("the sheet's close draws the 3px ring-ring focus ring", () => {
		render(
			<Sheet open>
				<SheetContent>
					<SheetTitle>Title</SheetTitle>
					<SheetDescription>Body</SheetDescription>
				</SheetContent>
			</Sheet>,
		);
		expectPrimitiveRing(screen.getByRole("button", { name: "Close" }));
	});
});
