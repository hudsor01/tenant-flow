/**
 * @vitest-environment jsdom
 * "Mark signed (N)" in the leases selection bar (P1-9, 2026-12-21). N counts
 * the selected drafts only; the confirm step is the single action's; the run
 * sends the selected drafts and nothing else.
 */

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { markSignedConfirmText } from "#components/leases/mark-signed-on-paper-text";
import { render } from "#test/utils/test-render";
import type { LeaseDisplay } from "../lease-utils";

const { mutation, logError } = vi.hoisted(() => ({
	mutation: { mutateAsync: vi.fn(), isPending: false },
	logError: vi.fn(),
}));

vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ error: logError, info: vi.fn(), warn: vi.fn() }),
}));

vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperBulkMutation: () => mutation,
}));

import { LeasesTable } from "../leases-table";

function lease(id: string, leaseStatus: string, status = leaseStatus) {
	return {
		id,
		tenantName: `Tenant ${id}`,
		propertyName: "Maple Apartments",
		unitNumber: "4B",
		status,
		startDate: "2026-01-01",
		endDate: "2027-12-31",
		rentAmount: 1500,
		original: {
			id,
			unit_id: "unit-1",
			primary_tenant_id: "tenant-1",
			owner_user_id: "owner-1",
			lease_status: leaseStatus,
			start_date: "2026-01-01",
			end_date: "2027-12-31",
			rent_amount: 1500,
			tenant_signed_at: null,
			created_at: null,
			tenant: null,
			unit: null,
		},
	} satisfies LeaseDisplay;
}

const DRAFT_1 = lease("d1", "draft");
const DRAFT_2 = lease("d2", "draft");
const DRAFT_3 = lease("d3", "draft");
const ACTIVE = lease("a1", "active");
const EXPIRING = lease("a2", "active", "expiring");
const PENDING = lease("p1", "pending_signature");
const ALL = [DRAFT_1, ACTIVE, DRAFT_2, EXPIRING, PENDING, DRAFT_3];

function renderTable(selected: string[], shown: LeaseDisplay[] = ALL) {
	return render(
		<LeasesTable
			leases={shown}
			allLeases={ALL}
			paginatedLeases={shown}
			searchQuery=""
			statusFilter="all"
			sortField="tenant"
			sortDirection="asc"
			selectedRows={new Set(selected)}
			currentPage={1}
			totalPages={1}
			itemsPerPage={10}
			onSearchChange={vi.fn()}
			onStatusFilterChange={vi.fn()}
			onSort={vi.fn()}
			onToggleSelectAll={vi.fn()}
			onToggleSelect={vi.fn()}
			onPageChange={vi.fn()}
			onView={vi.fn()}
			onEdit={vi.fn()}
			onRenew={vi.fn()}
			onTerminate={vi.fn()}
			onClearSelection={vi.fn()}
		/>,
	);
}

describe("leases selection bar: Mark signed", () => {
	beforeEach(() => {
		mutation.mutateAsync
			.mockReset()
			.mockResolvedValue({ activated: 0, failed: 0 });
		mutation.isPending = false;
		logError.mockReset();
	});

	it("is absent with nothing selected", () => {
		renderTable([]);
		expect(
			screen.queryByRole("button", { name: /^Mark signed/ }),
		).not.toBeInTheDocument();
	});

	it("counts the selected drafts only", () => {
		renderTable(["d1", "a1", "d2", "a2", "p1"]);
		expect(screen.getByText("5 selected")).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Mark signed (2)" }),
		).toBeEnabled();
	});

	it("is off when no selected lease is a draft", () => {
		renderTable(["a1", "a2", "p1"]);
		expect(
			screen.getByRole("button", { name: "Mark signed (0)" }),
		).toBeDisabled();
	});

	it("counts a selected draft the filter hides", () => {
		renderTable(["d1", "d3"], [ACTIVE]);
		expect(
			screen.getByRole("button", { name: "Mark signed (2)" }),
		).toBeEnabled();
	});

	it("asks first with the single action's words, then sends the selected drafts in table order", async () => {
		const user = userEvent.setup();
		renderTable(["d3", "a1", "d1", "p1"]);

		await user.click(screen.getByRole("button", { name: "Mark signed (2)" }));
		const dialog = await screen.findByRole("alertdialog", {
			name: "Mark 2 leases as signed?",
		});
		expect(dialog).toHaveTextContent(
			"Use this when you and the tenants signed the leases outside TenantFlow. They become Active and count toward your scheduled rent. TenantFlow records no signatures for them.",
		);
		expect(mutation.mutateAsync).not.toHaveBeenCalled();

		await user.click(screen.getByRole("button", { name: "Mark as signed" }));

		expect(mutation.mutateAsync).toHaveBeenCalledTimes(1);
		expect(mutation.mutateAsync).toHaveBeenCalledWith(["d1", "d3"]);
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
	});

	it("asks about one lease in the single action's exact words", async () => {
		const user = userEvent.setup();
		renderTable(["d2"]);

		await user.click(screen.getByRole("button", { name: "Mark signed (1)" }));
		const dialog = await screen.findByRole("alertdialog", {
			name: "Mark this lease as signed?",
		});
		expect(dialog).toHaveTextContent(
			"Use this when you and the tenant signed the lease outside TenantFlow. It becomes Active and counts toward your scheduled rent. TenantFlow records no signatures for it.",
		);
		expect(
			screen.getByRole("button", { name: "Keep as draft" }),
		).toBeInTheDocument();
	});

	it("changes nothing when the owner keeps the drafts", async () => {
		const user = userEvent.setup();
		renderTable(["d1", "d2"]);

		await user.click(screen.getByRole("button", { name: "Mark signed (2)" }));
		await user.click(
			await screen.findByRole("button", { name: "Keep as drafts" }),
		);

		expect(mutation.mutateAsync).not.toHaveBeenCalled();
	});

	it("is off while a run is under way", () => {
		mutation.isPending = true;
		renderTable(["d1"]);
		expect(
			screen.getByRole("button", { name: "Mark signed (1)" }),
		).toBeDisabled();
	});
});

describe("markSignedConfirmText", () => {
	it("says the same two facts for one lease and for several", () => {
		for (const count of [1, 2, 40]) {
			const text = markSignedConfirmText(count);
			expect(text.description).toMatch(/becomes? Active/);
			expect(text.description).toMatch(
				/TenantFlow records no signatures for (it|them)\.$/,
			);
		}
		expect(markSignedConfirmText(40).title).toBe("Mark 40 leases as signed?");
	});
});
