/**
 * A maintenance request's timeline (QA B-10, D-02).
 *
 * It showed only "Request Created": status changes and expenses never reached
 * it, and an in-progress request got a "Work Started" event at an invented time
 * (the scheduled date, else the creation, else now). Each time printed as
 * `toLocaleString()` ("11/28/2026, 1:29:37 PM") beside "Nov 28, 2026"
 * elsewhere, and a date-only scheduled date as the evening before in US zones.
 *
 * Now every event has a recorded time: the request's own columns, each status
 * change's activity row and each expense's created_at, in time order, printed
 * through formatDate.
 *
 * @vitest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MaintenanceStatusActivity } from "#hooks/api/query-keys/maintenance-mappers";
import { generateTimeline } from "../maintenance-utils";
import { TimelineCard } from "../timeline-card";

const REQUEST = {
	created_at: "2026-11-28T10:00:00Z",
	scheduled_date: null,
	completed_at: null,
};

function change(
	id: string,
	description: string | null,
	created_at: string,
): MaintenanceStatusActivity {
	return { id, description, created_at };
}

function expense(
	id: string,
	created_at: string | null,
	overrides: { amount?: number; vendor_name?: string | null } = {},
) {
	return {
		id,
		amount: overrides.amount ?? 12.34,
		vendor_name:
			overrides.vendor_name === undefined
				? "Ace Plumbing"
				: overrides.vendor_name,
		expense_date: "2026-11-27",
		created_at,
	};
}

describe("generateTimeline", () => {
	it("invents no event: a request with only a creation shows only that", () => {
		// In progress with no recorded change: no "Work Started" at a made-up time.
		const inProgress = { ...REQUEST, status: "in_progress" };
		const events = generateTimeline(inProgress);
		expect(events.map((e) => e.title)).toEqual(["Request Created"]);
		expect(events.some((e) => e.title === "Work Started")).toBe(false);
	});

	it("merges status changes and expenses with the request's events, oldest first", () => {
		const events = generateTimeline(
			REQUEST,
			[expense("e1", "2026-11-28T12:00:00Z")],
			[
				change("a2", "Leaky faucet is now In Progress", "2026-11-28T13:00:00Z"),
				change("a1", "Leaky faucet is now Assigned", "2026-11-28T11:00:00Z"),
			],
		);
		expect(events.map((e) => [e.type, e.title, e.timestamp])).toEqual([
			["created", "Request Created", "2026-11-28T10:00:00Z"],
			["assigned", "Status Changed to Assigned", "2026-11-28T11:00:00Z"],
			["expense_added", "Expense Added", "2026-11-28T12:00:00Z"],
			[
				"status_change",
				"Status Changed to In Progress",
				"2026-11-28T13:00:00Z",
			],
		]);
		expect(events[2]?.description).toBe("$12.34, Ace Plumbing");
	});

	it("shows a completion its history records once, not again from completed_at", () => {
		const events = generateTimeline(
			{ ...REQUEST, completed_at: "2026-11-29T09:00:00Z" },
			[],
			[change("a1", "Leaky faucet is now Completed", "2026-11-29T09:00:00Z")],
		);
		expect(events.filter((e) => e.type === "completed")).toEqual([
			expect.objectContaining({ title: "Status Changed to Completed" }),
		]);
	});

	it("shows completed_at when no history records the completion", () => {
		const events = generateTimeline({
			...REQUEST,
			completed_at: "2026-11-29T09:00:00Z",
		});
		expect(events.map((e) => e.title)).toEqual([
			"Request Created",
			"Request Completed",
		]);
	});

	it("keeps a status row it cannot read as written", () => {
		const [, event] = generateTimeline(
			REQUEST,
			[],
			[change("a1", "Leaky faucet -> archived", "2026-11-28T11:00:00Z")],
		);
		expect(event).toMatchObject({
			type: "status_change",
			title: "Status Changed",
			description: "Leaky faucet -> archived",
		});
	});

	it("dates an expense without created_at by its expense date, and names no vendor it lacks", () => {
		const [first] = generateTimeline({ ...REQUEST, created_at: null }, [
			expense("e1", null, { amount: 40, vendor_name: null }),
		]);
		expect(first).toMatchObject({
			type: "expense_added",
			timestamp: "2026-11-27",
			description: "$40.00",
		});
	});

	it("orders a date-only scheduled date among timestamps", () => {
		const events = generateTimeline(
			{ ...REQUEST, scheduled_date: "2026-11-30" },
			[],
			[
				change("a1", "Leaky faucet is now Assigned", "2026-11-29T00:00:00Z"),
				change("a2", "Leaky faucet is now On Hold", "2026-12-02T00:00:00Z"),
			],
		);
		expect(events.map((e) => e.id)).toEqual([
			"created",
			"status-a1",
			"scheduled",
			"status-a2",
		]);
	});
});

describe("TimelineCard", () => {
	it("prints each event's time through formatTimelineTime", () => {
		render(
			<TimelineCard
				timeline={generateTimeline(
					{ ...REQUEST, scheduled_date: "2026-12-03" },
					[],
					[],
				)}
				loadFailed={false}
				onRetry={() => undefined}
			/>,
		);
		expect(screen.getByText("Dec 3, 2026")).toBeInTheDocument();
		const created = screen.getByText(/^Nov 28, 2026, /);
		expect(created.tagName).toBe("TIME");
		expect(created).toHaveAttribute("dateTime", "2026-11-28T10:00:00Z");
		expect(document.body.textContent).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
	});

	it("says so when there is no activity", () => {
		render(
			<TimelineCard
				timeline={[]}
				loadFailed={false}
				onRetry={() => undefined}
			/>,
		);
		expect(screen.getByText("No activity yet")).toBeInTheDocument();
	});

	// 66.4-22 review cycle 14: an unloaded timeline is not "no activity".
	it("shows skeleton rows, not the empty state, until its sources load", () => {
		render(
			<TimelineCard
				timeline={undefined}
				loadFailed={false}
				onRetry={() => undefined}
			/>,
		);
		expect(screen.queryByText("No activity yet")).toBeNull();
		expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
	});

	it("says the timeline could not load, and Try again retries", async () => {
		const onRetry = vi.fn();
		render(<TimelineCard timeline={undefined} loadFailed onRetry={onRetry} />);
		expect(screen.getByText("Couldn't load the timeline.")).toBeInTheDocument();
		await userEvent
			.setup()
			.click(screen.getByRole("button", { name: "Try again" }));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});
});
