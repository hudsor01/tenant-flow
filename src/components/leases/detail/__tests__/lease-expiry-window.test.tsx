/**
 * The lease page flags a lease ending soon on the window the leases list and
 * the dashboard use, EXPIRING_LEASE_WINDOW_DAYS (60), not its own 30: a lease
 * 45 days from its end read "Expiring" on /leases and plain on its own page.
 */
import { screen } from "@testing-library/react";
import { addDays } from "date-fns";
import { describe, expect, it, vi } from "vitest";
import { LeaseDetailsTab } from "#components/leases/detail/lease-details-tab";
import { LeaseHeader } from "#components/leases/detail/lease-header";
import { EXPIRING_LEASE_WINDOW_DAYS } from "#hooks/api/query-keys/lease-keys";
import { formatLocalYmd } from "#lib/formatters/date";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import type { Lease } from "#types/core";

vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
}));
vi.mock("#hooks/api/use-lease-lifecycle-mutations", () => ({
	useTerminateLeaseMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useRenewLeaseMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("#components/leases/download-signed-lease-button", () => ({
	DownloadSignedLeaseButton: () => null,
}));
vi.mock("#components/leases/rent-increase-notice-dialog", () => ({
	RentIncreaseNoticeDialog: () => null,
}));

function activeLeaseEndingIn(days: number): Lease {
	return {
		...DEFAULT_LEASE,
		lease_status: "active",
		start_date: formatLocalYmd(addDays(new Date(), -300)),
		end_date: formatLocalYmd(addDays(new Date(), days)),
	};
}

function renderHeader(lease: Lease) {
	render(
		<LeaseHeader
			lease={lease}
			tenant={null}
			propertyName="Maple Court"
			unitName="4B"
			onCancelSignature={async () => undefined}
			isCancelling={false}
			onUploadSignedCopy={() => undefined}
		/>,
	);
}

describe("the lease page's ending-soon window", () => {
	it("is the app's window, 60 days", () => {
		expect(EXPIRING_LEASE_WINDOW_DAYS).toBe(60);
	});

	it("badges a lease 45 days from its end in the header", () => {
		renderHeader(activeLeaseEndingIn(45));
		expect(screen.getByText("Expires in 45 days")).toBeInTheDocument();
	});

	it("badges a lease on the window's last day, not the day after", () => {
		renderHeader(activeLeaseEndingIn(EXPIRING_LEASE_WINDOW_DAYS));
		expect(
			screen.getByText(`Expires in ${EXPIRING_LEASE_WINDOW_DAYS} days`),
		).toBeInTheDocument();
	});

	it("leaves a lease past the window unbadged", () => {
		renderHeader(activeLeaseEndingIn(EXPIRING_LEASE_WINDOW_DAYS + 1));
		expect(screen.queryByText(/^Expires in/)).toBeNull();
	});

	it("colours the Details tab's period line as ending soon at 45 days", () => {
		render(
			<LeaseDetailsTab
				lease={activeLeaseEndingIn(45)}
				tenant={null}
				unit={null}
			/>,
		);
		const line = screen.getByText(/45 days/);
		expect(line.className).toContain("text-warning-text");
	});

	it("says a lease ended today ended, not that it expires today", () => {
		const lease = activeLeaseEndingIn(0);
		const { rerender } = render(
			<LeaseDetailsTab lease={lease} tenant={null} unit={null} />,
		);
		expect(screen.getByText("Expires today")).toBeInTheDocument();

		rerender(
			<LeaseDetailsTab
				lease={{ ...lease, lease_status: "terminated" }}
				tenant={null}
				unit={null}
			/>,
		);
		expect(screen.getByText("Ended")).toBeInTheDocument();
		expect(screen.queryByText("Expires today")).toBeNull();
	});
});
