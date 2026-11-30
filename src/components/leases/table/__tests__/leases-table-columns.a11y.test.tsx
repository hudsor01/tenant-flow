/**
 * @vitest-environment jsdom
 * A11Y-02: row-select checkbox accessible name (LeaseRow)
 *
 * Proves the row-select <input type="checkbox"> has an accessible name
 * derived from aria-label. getByRole('checkbox', { name }) resolves ONLY
 * if the accessible-name association is correct.
 */

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import type { LeaseDisplay } from "../lease-utils";
import { LeaseRow } from "../leases-table-columns";

const stubLease: LeaseDisplay = {
	id: "lease-1",
	tenantName: "Jane Doe",
	propertyName: "Maple Apartments",
	unitNumber: "4B",
	status: "active",
	startDate: "2026-01-01",
	endDate: "2026-12-31",
	rentAmount: 1500,
	original: {
		id: "lease-1",
		unit_id: "unit-1",
		primary_tenant_id: "tenant-1",
		owner_user_id: "owner-1",
		lease_status: "active",
		start_date: "2026-01-01",
		end_date: "2026-12-31",
		rent_amount: 1500,
		tenant_signed_at: null,
		created_at: null,
		tenant: null,
		unit: null,
	},
};

function renderRow(lease: LeaseDisplay = stubLease) {
	const handlers = {
		onView: vi.fn(),
		onEdit: vi.fn(),
		onRenew: vi.fn(),
		onTerminate: vi.fn(),
	};
	render(
		<table>
			<tbody>
				<LeaseRow
					lease={lease}
					virtualRow={{
						index: 0,
						start: 0,
						size: 72,
						end: 72,
						key: 0,
						lane: 0,
					}}
					measureElement={() => {}}
					isSelected={false}
					onToggleSelect={vi.fn()}
					{...handlers}
				/>
			</tbody>
		</table>,
	);
	return handlers;
}

describe("LeaseRow a11y (A11Y-02)", () => {
	test("row-select checkbox has an accessible name", () => {
		renderRow();
		const checkbox = screen.getByRole("checkbox", { name: /select/i });
		expect(checkbox).toBeInTheDocument();
	});

	test("accessible name includes the lease tenant identifier", () => {
		renderRow();
		expect(
			screen.getByRole("checkbox", { name: /select lease jane doe/i }),
		).toBeInTheDocument();
	});

	// QA 2026-11-29 F44: one named menu button per row, listing only the
	// actions the row's lease takes, so every row's actions cell is the same.
	test("the row's one actions button is named for its lease", () => {
		renderRow();
		// The tenant's name opens the lease too; the menu is the row's only
		// other button.
		expect(
			screen.getAllByRole("button").map((button) => button.textContent),
		).toEqual(["Jane Doe", ""]);
		expect(
			screen.getByRole("button", { name: "Actions for lease Jane Doe" }),
		).toBeInTheDocument();
	});

	test("an active lease's menu lists view, edit, renew and terminate", async () => {
		const user = userEvent.setup();
		const handlers = renderRow();
		await user.click(
			screen.getByRole("button", { name: "Actions for lease Jane Doe" }),
		);
		const menu = await screen.findByRole("menu");
		expect(
			within(menu)
				.getAllByRole("menuitem")
				.map((item) => item.textContent),
		).toEqual(["View Lease", "Edit Lease", "Renew Lease", "Terminate Lease"]);
		await user.click(
			within(menu).getByRole("menuitem", { name: "Renew Lease" }),
		);
		expect(handlers.onRenew).toHaveBeenCalledWith(stubLease);
	});

	test("an expiring lease is active and can be renewed", async () => {
		const user = userEvent.setup();
		renderRow({ ...stubLease, status: "expiring" });
		await user.click(
			screen.getByRole("button", { name: "Actions for lease Jane Doe" }),
		);
		const menu = await screen.findByRole("menu");
		expect(
			within(menu).getByRole("menuitem", { name: "Renew Lease" }),
		).toBeInTheDocument();
	});

	test("a draft lease's menu lists only view and edit", async () => {
		const user = userEvent.setup();
		const handlers = renderRow({
			...stubLease,
			status: "draft",
			original: { ...stubLease.original, lease_status: "draft" },
		});
		await user.click(
			screen.getByRole("button", { name: "Actions for lease Jane Doe" }),
		);
		const menu = await screen.findByRole("menu");
		expect(
			within(menu)
				.getAllByRole("menuitem")
				.map((item) => item.textContent),
		).toEqual(["View Lease", "Edit Lease"]);
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit Lease" }),
		);
		expect(handlers.onEdit).toHaveBeenCalledWith("lease-1");
	});

	test("the rent prints in whole dollars", () => {
		renderRow();
		expect(screen.getByText("$1,500")).toBeInTheDocument();
	});
});
