/**
 * @vitest-environment jsdom
 * The properties view switch is the ToggleGroup primitive (QA 2026-11-28
 * C-08): a single-choice radiogroup named "View mode", where two bare buttons
 * declared role="tab" with no tablist owner or tabpanel.
 */

import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { PropertyToolbar } from "#components/properties/property-toolbar";
import { render } from "#test/utils/test-render";

function renderToolbar(viewMode: "grid" | "table") {
	const onViewModeChange = vi.fn();
	render(
		<PropertyToolbar
			searchQuery=""
			statusFilter="all"
			typeFilter="all"
			viewMode={viewMode}
			filteredCount={2}
			onSearchChange={vi.fn()}
			onStatusFilterChange={vi.fn()}
			onTypeFilterChange={vi.fn()}
			onViewModeChange={onViewModeChange}
		/>,
	);
	return { onViewModeChange };
}

describe("the properties view switch", () => {
	it("is a radio group named View mode, with no tab roles", () => {
		renderToolbar("grid");
		expect(screen.getByRole("radiogroup", { name: "View mode" })).toBeTruthy();
		expect(screen.queryAllByRole("tab")).toHaveLength(0);
		expect(
			screen.getByRole("radio", { name: "Grid" }).getAttribute("aria-checked"),
		).toBe("true");
		expect(
			screen.getByRole("radio", { name: "Table" }).getAttribute("aria-checked"),
		).toBe("false");
	});

	it("switches the view on a click and ignores a click on the chosen view", async () => {
		const user = userEvent.setup();
		const { onViewModeChange } = renderToolbar("grid");

		await user.click(screen.getByRole("radio", { name: "Table" }));
		expect(onViewModeChange).toHaveBeenLastCalledWith("table");

		onViewModeChange.mockClear();
		await user.click(screen.getByRole("radio", { name: "Grid" }));
		expect(onViewModeChange).not.toHaveBeenCalled();
	});
});
