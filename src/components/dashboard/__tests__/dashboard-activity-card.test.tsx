import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ActivityItem } from "#types/activity";
import { activityHref, collapseActivity } from "../activity-feed";
import { DashboardActivityCard } from "../dashboard-activity-card";

const { mockUseDashboardActivity } = vi.hoisted(() => ({
	mockUseDashboardActivity: vi.fn(),
}));

vi.mock("#hooks/api/use-dashboard-hooks", () => ({
	useDashboardActivity: () => mockUseDashboardActivity(),
}));

function makeActivity(
	overrides: Partial<ActivityItem> & { id: string },
): ActivityItem {
	return {
		user_id: "owner-1",
		action: "Lease signed",
		entityType: "lease",
		entityId: "lease-1",
		entityName: "Owner signed lease agreement",
		created_at: new Date().toISOString(),
		...overrides,
	};
}

describe("DashboardActivityCard", () => {
	it("shows the first five rows, then the rest behind Show more", async () => {
		const items = Array.from({ length: 10 }, (_, i) =>
			makeActivity({
				id: `a-${i}`,
				entityId: `lease-${i}`,
				action: `Action number ${i}`,
			}),
		);
		mockUseDashboardActivity.mockReturnValue({ data: items, isLoading: false });

		render(<DashboardActivityCard />);

		expect(screen.getAllByRole("listitem")).toHaveLength(5);
		expect(screen.queryByText(/Action number 5/)).not.toBeInTheDocument();

		const more = screen.getByRole("button", { name: "Show 5 more" });
		expect(more).toHaveAttribute("aria-expanded", "false");
		await userEvent.click(more);

		expect(screen.getAllByRole("listitem")).toHaveLength(10);
		expect(screen.getByText(/Action number 9/)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
			"aria-expanded",
			"true",
		);
	});

	it("offers no Show more when every row fits", () => {
		mockUseDashboardActivity.mockReturnValue({
			data: [makeActivity({ id: "a-1" }), makeActivity({ id: "a-2" })],
			isLoading: false,
		});

		render(<DashboardActivityCard />);

		expect(screen.queryByRole("button")).toBeNull();
	});

	it("states a same-day row's time", () => {
		const at = new Date();
		at.setHours(9, 5, 0, 0);
		mockUseDashboardActivity.mockReturnValue({
			data: [makeActivity({ id: "a-1", created_at: at.toISOString() })],
			isLoading: false,
		});

		render(<DashboardActivityCard />);

		expect(screen.getByText("Today, 9:05 AM")).toBeInTheDocument();
	});

	it("links each row to the record it names, with no unread dot or read control", () => {
		mockUseDashboardActivity.mockReturnValue({
			data: [makeActivity({ id: "a-1", entityId: "lease-1" })],
			isLoading: false,
		});

		const { container } = render(<DashboardActivityCard />);

		// The 2026-12-12 audit reversed ACT-02's link-less rows.
		const row = screen.getByRole("listitem");
		expect(within(row).getByRole("link")).toHaveAttribute(
			"href",
			"/leases/lease-1",
		);
		// Still no notification affordances: no unread dot, no mark-read.
		expect(container.querySelector(".bg-primary.rounded-full")).toBeNull();
		expect(within(row).queryByRole("button")).toBeNull();
		expect(screen.queryByText(/mark/i)).toBeNull();
	});

	it("shows a row's whole line on hover, since the row truncates it", () => {
		mockUseDashboardActivity.mockReturnValue({
			data: [
				makeActivity({ id: "a-1" }),
				makeActivity({ id: "a-2", entityId: "lease-2", entityName: "" }),
			],
			isLoading: false,
		});

		render(<DashboardActivityCard />);

		const [named, bare] = screen.getAllByRole("listitem");
		expect(
			within(named!).getByTitle("Lease signed · Owner signed lease agreement"),
		).toHaveClass("truncate");
		expect(within(bare!).getByTitle("Lease signed")).toHaveClass("truncate");
	});

	it("leaves a row with no page as plain text", () => {
		mockUseDashboardActivity.mockReturnValue({
			data: [makeActivity({ id: "a-1", entityType: "payment" })],
			isLoading: false,
		});

		render(<DashboardActivityCard />);

		expect(within(screen.getByRole("listitem")).queryByRole("link")).toBeNull();
	});

	it("marks a row whose record was deleted, and links it nowhere", () => {
		mockUseDashboardActivity.mockReturnValue({
			data: [
				makeActivity({ id: "a-1", entityDeleted: true }),
				makeActivity({ id: "a-2", entityId: "lease-2" }),
			],
			isLoading: false,
		});

		render(<DashboardActivityCard />);

		const [deleted, live] = screen.getAllByRole("listitem");
		expect(within(deleted!).queryByRole("link")).toBeNull();
		expect(within(deleted!).getByText("Deleted")).toBeInTheDocument();
		expect(within(live!).getByRole("link")).toHaveAttribute(
			"href",
			"/leases/lease-2",
		);
		expect(within(live!).queryByText("Deleted")).toBeNull();
	});

	it("renders the Empty compound with 'No activity yet' when there is no activity", () => {
		mockUseDashboardActivity.mockReturnValue({ data: [], isLoading: false });

		render(<DashboardActivityCard />);

		expect(screen.getByText("No activity yet")).toBeInTheDocument();
	});

	it("maps the document entity type to the FileUp glyph (ACT-02 launch palette)", () => {
		mockUseDashboardActivity.mockReturnValue({
			data: [
				makeActivity({
					id: "d-1",
					entityType: "document",
					action: "Document uploaded",
				}),
			],
			isLoading: false,
		});

		const { container } = render(<DashboardActivityCard />);

		expect(container.querySelector("svg.lucide-file-up")).not.toBeNull();
	});
});

describe("collapseActivity", () => {
	const created = (id: string, lease: string) =>
		makeActivity({ id, entityId: lease, action: "Lease created" });
	const activated = (id: string, lease: string) =>
		makeActivity({ id, entityId: lease, action: "Lease activated" });

	it("drops a lease's creation row when a newer row names that lease", () => {
		const feed = [activated("2", "lease-a"), created("1", "lease-a")];
		expect(collapseActivity(feed).map((row) => row.id)).toEqual(["2"]);
	});

	it("keeps a creation row that is the lease's newest", () => {
		const feed = [created("2", "lease-b"), activated("1", "lease-a")];
		expect(collapseActivity(feed).map((row) => row.id)).toEqual(["2", "1"]);
	});

	it("keeps rows of other entities, in order", () => {
		const feed = [
			makeActivity({
				id: "3",
				entityType: "property",
				entityId: "p-1",
				action: "Property added",
			}),
			activated("2", "lease-a"),
			created("1", "lease-a"),
		];
		expect(collapseActivity(feed).map((row) => row.id)).toEqual(["3", "2"]);
	});
});

describe("activityHref", () => {
	const row = (entityType: string, entityId = "id-1") =>
		makeActivity({ id: "a", entityType, entityId });

	it.each([
		["property", "/properties/id-1"],
		["lease", "/leases/id-1"],
		["maintenance_request", "/maintenance/id-1"],
		["maintenance", "/maintenance/id-1"],
		["tenant", "/tenants/id-1"],
		["document", "/documents/vault"],
	])("sends a %s row to %s", (type, href) => {
		expect(activityHref(row(type))).toBe(href);
	});

	it("has no link for an unknown type or a missing id", () => {
		expect(activityHref(row("payment"))).toBeNull();
		expect(activityHref(row("lease", ""))).toBeNull();
	});

	it.each(["property", "lease", "maintenance_request", "tenant", "document"])(
		"has no link for a %s row whose record was deleted",
		(type) => {
			expect(activityHref({ ...row(type), entityDeleted: true })).toBeNull();
		},
	);
});
