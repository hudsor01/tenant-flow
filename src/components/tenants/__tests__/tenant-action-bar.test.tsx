/**
 * The tenant action bar's Deselect all is the labelled 44px IconButton with the
 * primitives' 3px focus ring (QA 2026-11-28 S-06, D10), as the property action
 * bar's Clear selection is. It was a bare 22px button with a 2px ring.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TenantActionBar } from "../tenant-action-bar";

describe("the tenant action bar's Deselect all", () => {
	it("is a 44px icon button with the 3px ring that clears the selection", async () => {
		const onClose = vi.fn();
		render(
			<TenantActionBar
				selectedCount={2}
				isVisible
				onDelete={vi.fn()}
				onExport={vi.fn()}
				onClose={onClose}
			/>,
		);
		const deselect = screen.getByRole("button", { name: "Deselect all" });
		expect(deselect).toHaveClass(
			"min-h-11",
			"min-w-11",
			"focus-visible:ring-[3px]",
			"focus-visible:ring-ring",
		);
		expect(deselect.className).not.toMatch(/focus-visible:ring-2/);
		await userEvent.click(deselect);
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});
