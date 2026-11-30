/**
 * @vitest-environment jsdom
 * The maintenance view switch is the ToggleGroup primitive (QA 2026-11-28
 * C-08), as on properties: a single-choice radiogroup named "View mode", where
 * two bare buttons told assistive tech nothing about which view was on.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MaintenanceOverviewTab } from "../maintenance-view-tabs";

vi.mock("../kanban/maintenance-kanban.client", () => ({
	MaintenanceKanban: () => <div>kanban</div>,
}));
vi.mock("../table/maintenance-table.client", () => ({
	MaintenanceTableClient: () => <div>table</div>,
}));

function renderTab(currentView: "kanban" | "table") {
	const onViewChange = vi.fn();
	render(
		<MaintenanceOverviewTab
			searchQuery=""
			onSearchChange={vi.fn()}
			currentView={currentView}
			onViewChange={onViewChange}
			filteredRequests={[]}
		/>,
	);
	return { onViewChange };
}

describe("the maintenance view switch", () => {
	it("is a radio group named View mode that marks the chosen view", () => {
		renderTab("kanban");
		expect(
			screen.getByRole("radiogroup", { name: "View mode" }),
		).toBeInTheDocument();
		expect(screen.getByRole("radio", { name: "Kanban" })).toHaveAttribute(
			"aria-checked",
			"true",
		);
		expect(screen.getByRole("radio", { name: "List" })).toHaveAttribute(
			"aria-checked",
			"false",
		);
	});

	it("switches the view on a click and ignores a click on the chosen view", async () => {
		const user = userEvent.setup();
		const { onViewChange } = renderTab("kanban");

		await user.click(screen.getByRole("radio", { name: "List" }));
		expect(onViewChange).toHaveBeenLastCalledWith("table");

		onViewChange.mockClear();
		await user.click(screen.getByRole("radio", { name: "Kanban" }));
		expect(onViewChange).not.toHaveBeenCalled();
	});

	// QA 2026-11-29 F45: the New Request and Analytics cards repeated the
	// header's New Request button and the Insights tab.
	it("draws no quick-action cards", () => {
		renderTab("kanban");
		expect(screen.queryByRole("link", { name: /new request/i })).toBeNull();
		expect(screen.queryByRole("button", { name: /analytics/i })).toBeNull();
	});
});
