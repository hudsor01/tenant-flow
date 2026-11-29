/**
 * @vitest-environment jsdom
 * QA 2026-11-28 C-03: overlays share one size convention and one footer.
 *
 * DialogContent takes `size` (`default` sm:max-w-lg, `wide` sm:max-w-3xl)
 * instead of caller max-w classes: a bare `max-w-3xl` replaced the mobile
 * `max-w-[calc(100%-2rem)]` margin and lost to the base `sm:max-w-lg` from
 * 640px. SheetFooter lays out like DialogFooter.
 */

import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
} from "#components/ui/dialog";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetTitle,
} from "#components/ui/sheet";
import { render } from "#test/utils/test-render";

function renderDialog(size?: "default" | "wide") {
	return render(
		<Dialog open>
			<DialogContent {...(size ? { size } : {})}>
				<DialogTitle>Probe</DialogTitle>
				<DialogDescription>Probe</DialogDescription>
				<DialogFooter>Footer</DialogFooter>
			</DialogContent>
		</Dialog>,
	);
}

describe("overlay size convention (C-03)", () => {
	it("draws the default dialog at sm:max-w-lg with the mobile margin", () => {
		renderDialog();
		const dialog = screen.getByRole("dialog");
		expect(dialog).toHaveClass("max-w-[calc(100%-2rem)]", "sm:max-w-lg");
		expect(dialog).not.toHaveClass("sm:max-w-3xl");
	});

	it("draws a wide dialog at sm:max-w-3xl and keeps the mobile margin", () => {
		renderDialog("wide");
		const dialog = screen.getByRole("dialog");
		expect(dialog).toHaveClass("max-w-[calc(100%-2rem)]", "sm:max-w-3xl");
		expect(dialog).not.toHaveClass("sm:max-w-lg");
	});

	it("lays a sheet footer out like a dialog footer", () => {
		render(
			<Sheet open>
				<SheetContent>
					<SheetTitle>Probe</SheetTitle>
					<SheetDescription>Probe</SheetDescription>
					<SheetFooter>Sheet footer</SheetFooter>
				</SheetContent>
			</Sheet>,
		);
		const footer = screen.getByText("Sheet footer");
		expect(footer).toHaveClass(
			"flex",
			"flex-col-reverse",
			"gap-2",
			"sm:flex-row",
			"sm:justify-end",
		);
		expect(footer).not.toHaveClass("flex-col");
	});
});
