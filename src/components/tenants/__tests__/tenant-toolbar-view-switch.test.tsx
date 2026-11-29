/**
 * @vitest-environment jsdom
 * The tenants view switch is the ToggleGroup primitive (QA 2026-11-28 C-08),
 * as on properties: a single-choice radiogroup named "View mode", where two
 * bare buttons told assistive tech nothing about which view was on.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TenantToolbar } from "#components/tenants/tenant-toolbar";

function renderToolbar(viewMode: "table" | "grid") {
	const onViewModeChange = vi.fn();
	render(
		<TenantToolbar
			searchQuery=""
			onSearchChange={vi.fn()}
			statusFilter="all"
			onStatusFilterChange={vi.fn()}
			viewMode={viewMode}
			onViewModeChange={onViewModeChange}
			filteredCount={2}
		/>,
	);
	return { onViewModeChange };
}

describe("the tenants view switch", () => {
	it("is a radio group named View mode that marks the chosen view", () => {
		renderToolbar("table");
		const group = screen.getByRole("radiogroup", { name: "View mode" });
		expect(group).toBeInTheDocument();
		expect(screen.getByRole("radio", { name: "Table" })).toHaveAttribute(
			"aria-checked",
			"true",
		);
		expect(screen.getByRole("radio", { name: "Grid" })).toHaveAttribute(
			"aria-checked",
			"false",
		);
	});

	it("switches the view on a click and ignores a click on the chosen view", async () => {
		const user = userEvent.setup();
		const { onViewModeChange } = renderToolbar("table");

		await user.click(screen.getByRole("radio", { name: "Grid" }));
		expect(onViewModeChange).toHaveBeenLastCalledWith("grid");

		onViewModeChange.mockClear();
		await user.click(screen.getByRole("radio", { name: "Table" }));
		expect(onViewModeChange).not.toHaveBeenCalled();
	});
});
