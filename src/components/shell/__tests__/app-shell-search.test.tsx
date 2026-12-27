/**
 * The command palette's server search (L-25, E-02): typing two characters or
 * more searches every record type once typing pauses (250ms), the records
 * show under plain entity headings, a server match shows even when the row
 * does not contain the query (it matched on another column), and choosing one
 * goes to its page.
 *
 * @vitest-environment jsdom
 */

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CommandSearchGroup } from "#hooks/api/use-command-search";
import { render } from "#test/utils/test-render";
import { AppShellSearch } from "../app-shell-search";

const { mockUseCommandSearch } = vi.hoisted(() => ({
	mockUseCommandSearch: vi.fn(),
}));

vi.mock("#hooks/api/use-command-search", async (importOriginal) => ({
	...(await importOriginal<typeof import("#hooks/api/use-command-search")>()),
	useCommandSearch: mockUseCommandSearch,
}));

const FAUCET_GROUPS: CommandSearchGroup[] = [
	{
		entity: "maintenance",
		heading: "Maintenance",
		items: [
			{
				id: "req-1",
				label: "Leaky faucet",
				subtitle: "Maple Court · Unit 4B",
				href: "/maintenance/req-1",
			},
		],
	},
	{
		entity: "units",
		heading: "Units",
		items: [
			{
				id: "unit-1",
				label: "Unit 4B",
				subtitle: "Maple Court",
				href: "/properties/prop-1",
			},
		],
	},
];

function renderPalette(onSelect = vi.fn()) {
	render(
		<AppShellSearch
			open
			onOpenChange={vi.fn()}
			propertyItems={[
				{
					id: "prop-1",
					label: "Sunset Apartments",
					subtitle: "Austin, TX",
					href: "/properties/prop-1",
				},
			]}
			tenantItems={[
				{
					id: "tenant-1",
					label: "Ada Lovelace",
					subtitle: "ada@example.com",
					href: "/tenants/tenant-1",
				},
			]}
			commandGroups={[]}
			commandActions={[]}
			user={null}
			onSelect={onSelect}
			onSignOut={vi.fn()}
		/>,
	);
	return { onSelect, input: screen.getByRole("combobox") };
}

describe("AppShellSearch server search", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseCommandSearch.mockImplementation((term: string) => ({
			groups: term === "faucet" || term === "drips" ? FAUCET_GROUPS : [],
			isFetching: false,
		}));
	});

	it("waits for typing to pause, then searches the whole query once", async () => {
		const user = userEvent.setup();
		const { input } = renderPalette();

		await user.type(input, "faucet");
		// Not yet: the debounce holds the search until typing stops.
		expect(mockUseCommandSearch).not.toHaveBeenCalled();

		await waitFor(() =>
			expect(mockUseCommandSearch).toHaveBeenCalledWith("faucet"),
		);
		const terms = mockUseCommandSearch.mock.calls.map(([term]) => term);
		expect(terms.every((term) => term === "faucet")).toBe(true);
	});

	it("never searches the server for one character", async () => {
		const user = userEvent.setup();
		const { input } = renderPalette();

		await user.type(input, "f");
		// Past the debounce, inside act: the timer sets the (too short) term.
		await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

		expect(mockUseCommandSearch).not.toHaveBeenCalled();
	});

	it('shows "faucet"\'s maintenance request under a plain Maintenance heading', async () => {
		const user = userEvent.setup();
		const { input } = renderPalette();

		await user.type(input, "faucet");

		const maintenance = await screen.findByRole("group", {
			name: "Maintenance",
		});
		expect(
			within(maintenance).getByRole("option", { name: /Leaky faucet/ }),
		).toBeInTheDocument();
		expect(screen.getByRole("group", { name: "Units" })).toBeInTheDocument();
		// The six recent properties give way to the search's own results.
		expect(screen.queryByText("Sunset Apartments")).not.toBeInTheDocument();
		expect(screen.queryByText("No results found.")).not.toBeInTheDocument();
	});

	it("keeps a server match whose row does not contain the query", async () => {
		const user = userEvent.setup();
		const { input } = renderPalette();

		// The request matched "drips" on its description, which no row shows.
		await user.type(input, "drips");

		expect(
			await screen.findByRole("option", { name: /Leaky faucet/ }),
		).toBeInTheDocument();
	});

	it("opens the first result on Enter after it replaces a recent record", async () => {
		// The records arrive after the search starts, as the server's do.
		mockUseCommandSearch.mockImplementation(() => {
			const [arrived, setArrived] = useState(false);
			useEffect(() => {
				const timer = setTimeout(() => setArrived(true), 50);
				return () => clearTimeout(timer);
			}, []);
			return { groups: arrived ? FAUCET_GROUPS : [], isFetching: !arrived };
		});
		const user = userEvent.setup();
		const { input, onSelect } = renderPalette();

		// "sunset" highlights the recent property, which the results replace.
		// cmdk recovers its highlight only from the last row removed, and the
		// recent tenant is removed after it.
		await user.type(input, "sunset");
		await waitFor(() =>
			expect(
				screen.getByRole("option", { name: /Leaky faucet/ }),
			).toHaveAttribute("data-selected", "true"),
		);
		await user.keyboard("{Enter}");
		expect(onSelect).toHaveBeenCalledWith("/maintenance/req-1");
	});

	it("goes to the record's page when a result is chosen", async () => {
		const user = userEvent.setup();
		const { input, onSelect } = renderPalette();

		await user.type(input, "faucet");
		await user.click(
			await screen.findByRole("option", { name: /Leaky faucet/ }),
		);

		expect(onSelect).toHaveBeenCalledWith("/maintenance/req-1");
	});

	it("says nothing matched once the search settles empty", async () => {
		const user = userEvent.setup();
		const { input } = renderPalette();

		await user.type(input, "zzzz");

		await waitFor(() =>
			expect(mockUseCommandSearch).toHaveBeenCalledWith("zzzz"),
		);
		expect(await screen.findByText("No results found.")).toBeInTheDocument();
	});

	it("shows the recent records under plain headings before a search", () => {
		renderPalette();

		expect(
			screen.getByRole("group", { name: "Properties" }),
		).toBeInTheDocument();
		expect(screen.queryByText(/Recent/)).not.toBeInTheDocument();
	});
});
