import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { NotificationRow } from "#hooks/api/query-keys/notification-keys";
import { expectNavigation } from "#test/utils/expect-navigation";
import { NotificationBell } from "../notification-bell";
import { NotificationItem } from "../notification-item";

// vi.hoisted so the mark-read spy + the popover query state can be referenced
// inside the hoisted vi.mock factory (CLAUDE.md testing rule).
const h = vi.hoisted(() => ({
	markRead: vi.fn(),
	markUnread: vi.fn(),
	count: { current: 0 as number | undefined },
	listData: {
		current: {
			rows: [] as NotificationRow[],
			totalCount: 0,
		},
	},
}));

// Mock the whole notifications hook module. `useMarkNotificationRead` is the
// click-through write path under test; the remaining hooks are only exercised
// by the NotificationBell popover open/close case (D-10).
vi.mock("#hooks/api/use-notifications", () => ({
	useMarkNotificationRead: () => ({ mutate: h.markRead }),
	useMarkNotificationUnread: () => ({ mutate: h.markUnread }),
	useUnreadCount: () => ({ data: h.count.current }),
	useNotificationList: () => ({
		data: h.listData.current,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	}),
	useMarkAllNotificationsRead: () => ({ mutate: vi.fn(), isPending: false }),
}));

function makeRow(overrides: Partial<NotificationRow> = {}): NotificationRow {
	return {
		id: "n1",
		user_id: "u1",
		notification_type: "lease_signed",
		title: "Lease signed",
		message: "123 Main St",
		entity_type: "lease",
		entity_id: "l1",
		action_url: "/leases/l1",
		is_read: false,
		read_at: null,
		created_at: new Date().toISOString(),
		...overrides,
	};
}

describe("NotificationItem click-through (D-03/D-10)", () => {
	beforeEach(() => {
		h.markRead.mockClear();
	});

	it("marks an unread row read with its id and navigates to the resolved href", async () => {
		const navigations = expectNavigation();
		const user = userEvent.setup();
		const onNavigate = vi.fn();
		render(
			<ul>
				<NotificationItem
					notification={makeRow({ is_read: false })}
					onNavigate={onNavigate}
				/>
			</ul>,
		);

		const link = screen.getByRole("link", { name: /Lease signed/ });
		// Navigation target is the resolved (open-redirect-guarded) href.
		expect(link).toHaveAttribute("href", "/leases/l1");

		await user.click(link);

		expect(h.markRead).toHaveBeenCalledTimes(1);
		expect(h.markRead).toHaveBeenCalledWith("n1");
		// Click-through still closes the containing popover (S1).
		expect(onNavigate).toHaveBeenCalledTimes(1);
		// Marking it read does not cancel the click: it follows the link.
		expect(navigations).toEqual(["/leases/l1"]);
	});

	it("does not mark an already-read row read but still navigates", async () => {
		const navigations = expectNavigation();
		const user = userEvent.setup();
		const onNavigate = vi.fn();
		render(
			<ul>
				<NotificationItem
					notification={makeRow({ is_read: true })}
					onNavigate={onNavigate}
				/>
			</ul>,
		);

		const link = screen.getByRole("link", { name: /Lease signed/ });
		expect(link).toHaveAttribute("href", "/leases/l1");

		await user.click(link);

		expect(h.markRead).not.toHaveBeenCalled();
		expect(onNavigate).toHaveBeenCalledTimes(1);
		expect(navigations).toEqual(["/leases/l1"]);
	});
});

describe("NotificationItem read and unread button (NOTIF-03)", () => {
	beforeEach(() => {
		h.markRead.mockClear();
		h.markUnread.mockClear();
	});

	it.each([
		["read", "Mark as unread: Lease signed", h.markUnread, h.markRead],
		["unread", "Mark as read: Lease signed", h.markRead, h.markUnread],
	])("changes a %s row in place", async (state, name, called, other) => {
		const user = userEvent.setup();
		const onNavigate = vi.fn();
		render(
			<ul>
				<NotificationItem
					notification={makeRow({ is_read: state === "read" })}
					onNavigate={onNavigate}
				/>
			</ul>,
		);
		await user.click(screen.getByRole("button", { name }));

		expect(called).toHaveBeenCalledExactlyOnceWith("n1");
		expect(other).not.toHaveBeenCalled();
		// It follows no link (the suite fails on one) and leaves the bell open.
		expect(onNavigate).not.toHaveBeenCalled();
	});
});

describe("NotificationItem type visuals", () => {
	const LEDGER_URL = "/leases/00000000-0000-4000-8000-000000000001?tab=ledger";

	/** The row's icon chip and the icon inside it. */
	function chipOf(link: HTMLElement): { chip: Element; icon: Element } {
		const icon = link.querySelector("span > svg");
		if (!icon?.parentElement) throw new Error("no icon chip in the row");
		return { chip: icon.parentElement, icon };
	}

	it("shows a late-rent alert as CalendarX on the destructive chip, linking to the ledger", () => {
		render(
			<ul>
				<NotificationItem
					notification={makeRow({
						notification_type: "rent_late",
						title: "Rent is late",
						message: "Unit 2A, 123 Main St",
						action_url: LEDGER_URL,
					})}
				/>
			</ul>,
		);
		const link = screen.getByRole("link", { name: /Rent is late/ });
		// Phase 66.5 UI-23: CalendarX, not AlertTriangle (a system failure).
		const { chip, icon } = chipOf(link);
		expect(icon).toHaveClass("lucide-calendar-x");
		expect(icon).not.toHaveClass("lucide-triangle-alert");
		expect(icon).toHaveAttribute("aria-hidden", "true");
		expect(chip).toHaveClass("bg-destructive/10", "text-destructive-text");
		// resolveHref keeps the app-relative ledger URL, query included (T-66.5-18).
		expect(link).toHaveAttribute("href", LEDGER_URL);
	});

	it("falls back to the neutral Bell for an unmapped type", () => {
		render(
			<ul>
				<NotificationItem
					notification={makeRow({
						notification_type: "not_a_known_type",
						title: "Something happened",
					})}
				/>
			</ul>,
		);
		const link = screen.getByRole("link", { name: /Something happened/ });
		const { chip, icon } = chipOf(link);
		expect(icon).toHaveClass("lucide-bell");
		expect(icon).not.toHaveClass("lucide-calendar-x");
		expect(chip).toHaveClass("bg-muted", "text-muted-foreground");
		expect(chip).not.toHaveClass("bg-destructive/10");
	});
});

describe("NotificationBell popover open/close never marks read (D-10)", () => {
	beforeEach(() => {
		h.markRead.mockClear();
		h.count.current = 1;
		h.listData.current = {
			rows: [makeRow({ is_read: false })],
			totalCount: 1,
		};
	});

	it("opening then dismissing the popover triggers no mark-read", async () => {
		const user = userEvent.setup();
		render(<NotificationBell />);

		// Open the popover — the unread row renders but is never clicked.
		await user.click(
			screen.getByRole("button", { name: "Notifications, 1 unread" }),
		);
		expect(
			await screen.findByRole("link", { name: /Lease signed/ }),
		).toBeInTheDocument();

		// Dismiss via Escape (close, not click-through).
		await user.keyboard("{Escape}");
		await waitFor(() => {
			expect(
				screen.queryByRole("link", { name: /Lease signed/ }),
			).not.toBeInTheDocument();
		});

		// D-10: neither opening nor closing may mark anything read.
		expect(h.markRead).not.toHaveBeenCalled();
	});
});
