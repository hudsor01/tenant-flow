/**
 * "Signed on paper" through the real lease header (dashboard audit
 * 2026-12-12 B2). The save makes the lease active and the detail refetches:
 * the header renders again with lease_status "active" and the trigger goes.
 * The "Lease marked as signed" step must stay open through that, and its
 * "Upload signed copy" must open the page's Documents picker (the callback
 * from LeaseDetails), inside the owner's click.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LeaseHeader } from "#components/leases/detail/lease-header";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import type { Lease } from "#types/core";

const { mutation } = vi.hoisted(() => ({
	mutation: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperMutation: () => mutation,
	useDeleteLeaseMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("#components/leases/send-for-signature-button", () => ({
	SendForSignatureButton: () => null,
}));
vi.mock("#components/leases/download-signed-lease-button", () => ({
	DownloadSignedLeaseButton: () => null,
}));
vi.mock("#components/leases/rent-increase-notice-dialog", () => ({
	RentIncreaseNoticeDialog: () => null,
}));

const DRAFT: Lease = {
	...DEFAULT_LEASE,
	id: "3f2a9c1e-0000-4000-8000-000000000002",
	lease_status: "draft",
	end_date: "2030-06-30",
};
const ACTIVE: Lease = { ...DRAFT, lease_status: "active" };

function header(lease: Lease, onUploadSignedCopy: () => void) {
	return (
		<LeaseHeader
			lease={lease}
			tenant={null}
			propertyName="Maple Court"
			unitName="4B"
			onCancelSignature={async () => undefined}
			isCancelling={false}
			onUploadSignedCopy={onUploadSignedCopy}
		/>
	);
}

describe("Signed on paper on the lease header", () => {
	beforeEach(() => {
		mutation.mutateAsync.mockReset().mockResolvedValue({ ...ACTIVE });
	});

	it("keeps the post-save step open once the refetched lease is active, and its upload opens the page's picker", async () => {
		const upload = vi.fn();
		const user = userEvent.setup();
		const { rerender } = render(header(DRAFT, upload));

		await user.click(screen.getByRole("button", { name: "Signed on paper" }));
		await user.click(
			await screen.findByRole("button", { name: "Mark as signed" }),
		);
		expect(mutation.mutateAsync).toHaveBeenCalledWith(DRAFT.id);
		await screen.findByRole("alertdialog", { name: "Lease marked as signed" });

		// The detail refetches: the lease is active, the trigger is gone.
		rerender(header(ACTIVE, upload));
		expect(
			screen.queryByRole("button", { name: "Signed on paper" }),
		).toBeNull();
		expect(
			screen.getByRole("alertdialog", { name: "Lease marked as signed" }),
		).toBeInTheDocument();

		await user.click(
			screen.getByRole("button", { name: "Upload signed copy" }),
		);
		expect(upload).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		// The trigger is gone, so focus takes the heading, not <body>.
		await waitFor(() =>
			expect(screen.getByRole("heading", { level: 2 })).toHaveFocus(),
		);
	});

	it("shows no trigger on a lease that is not a draft", () => {
		render(header(ACTIVE, vi.fn()));
		expect(
			screen.queryByRole("button", { name: "Signed on paper" }),
		).toBeNull();
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});
});
