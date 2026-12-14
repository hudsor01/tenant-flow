/**
 * Renew Lease and Terminate Lease on the lease page's header (66.3 FIX-05).
 * Both lived only in the leases list's row menu; the header now opens the
 * row menu's own dialogs, for the same stored status (active only).
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LeaseHeader } from "#components/leases/detail/lease-header";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import type { Lease } from "#types/core";

const { terminateMutation, renewMutation } = vi.hoisted(() => ({
	terminateMutation: { mutateAsync: vi.fn(), isPending: false },
	renewMutation: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock("#hooks/api/use-lease-lifecycle-mutations", () => ({
	useTerminateLeaseMutation: () => terminateMutation,
	useRenewLeaseMutation: () => renewMutation,
}));
vi.mock("#components/leases/download-signed-lease-button", () => ({
	DownloadSignedLeaseButton: () => null,
}));
vi.mock("#components/leases/rent-increase-notice-dialog", () => ({
	RentIncreaseNoticeDialog: () => null,
}));
vi.mock("#components/leases/send-for-signature-button", () => ({
	SendForSignatureButton: () => null,
}));
vi.mock("#components/leases/sign-lease-button", () => ({
	SignLeaseButton: () => null,
}));
vi.mock("#hooks/api/use-lease-mutations", () => ({
	useMarkSignedOnPaperMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
	useDeleteLeaseMutation: () => ({
		mutateAsync: vi.fn(),
		isPending: false,
	}),
}));

const ACTIVE_LEASE: Lease = {
	...DEFAULT_LEASE,
	id: "3f2a9c1e-0000-4000-8000-000000000001",
	lease_status: "active",
	end_date: "2030-06-30",
};

function header(lease: Lease) {
	return (
		<LeaseHeader
			lease={lease}
			tenant={null}
			propertyName="Maple Court"
			unitName="4B"
			onCancelSignature={async () => undefined}
			isCancelling={false}
			onUploadSignedCopy={() => undefined}
		/>
	);
}

describe("the lease header's Renew and Terminate actions", () => {
	beforeEach(() => {
		terminateMutation.mutateAsync.mockReset().mockResolvedValue(undefined);
		renewMutation.mutateAsync.mockReset().mockResolvedValue(undefined);
	});

	it("wraps the heading and its badges rather than widening the page at 320px", () => {
		render(header(ACTIVE_LEASE));
		const heading = screen.getByRole("heading", { level: 2 });
		// owner-reflow-320 caught a long property name beside "Active" and
		// "Expires in 30 days" scrolling the page sideways (327px).
		expect(heading.parentElement?.className).toContain("flex-wrap");
		expect(heading.parentElement?.className).toContain("min-w-0");
		expect(heading.className).toContain("min-w-0");
		expect(heading.className).toContain("wrap-break-word");
	});

	it("an active lease offers Renew Lease before Edit Lease before Terminate Lease", () => {
		render(header(ACTIVE_LEASE));
		const renew = screen.getByRole("button", { name: "Renew Lease" });
		const edit = screen.getByRole("link", { name: "Edit Lease" });
		const terminate = screen.getByRole("button", { name: "Terminate Lease" });
		expect(
			renew.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			edit.compareDocumentPosition(terminate) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		// The visible text is the name (WCAG 2.5.3): no aria-label replaces it.
		expect(renew).not.toHaveAttribute("aria-label");
		expect(terminate).not.toHaveAttribute("aria-label");
	});

	it.each([
		"draft",
		"pending_signature",
		"terminated",
		"expired",
		"ended",
		"inactive",
	])("a %s lease offers neither action", (status) => {
		render(header({ ...ACTIVE_LEASE, lease_status: status }));
		expect(
			screen.queryByRole("button", { name: "Renew Lease" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Terminate Lease" }),
		).not.toBeInTheDocument();
		// Edit stays on every lease.
		expect(screen.getByRole("link", { name: "Edit Lease" })).toBeVisible();
	});

	// A delete never frees an occupied unit unseen or strands a signer: an
	// active lease is terminated first, a pending one cancelled first.
	it.each([
		["draft", true],
		["ended", true],
		["terminated", true],
		["expired", true],
		["active", false],
		["pending_signature", false],
	])("a %s lease offers Delete Lease: %s", (status, offered) => {
		render(header({ ...ACTIVE_LEASE, lease_status: status }));
		const button = screen.queryByRole("button", { name: "Delete Lease" });
		if (offered) expect(button).toBeVisible();
		else expect(button).not.toBeInTheDocument();
	});

	it("Renew Lease opens the row menu's renew dialog", async () => {
		const user = userEvent.setup();
		render(header(ACTIVE_LEASE));
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(screen.queryByText(/Create a new lease term/)).toBeNull();

		await user.click(screen.getByRole("button", { name: "Renew Lease" }));

		const dialog = await screen.findByRole("dialog", { name: /Renew/ });
		// Defaults one year past the current end date.
		expect(within(dialog).getByDisplayValue("2031-06-30")).toBeVisible();
	});

	it("reopening Renew defaults from the lease's new end date", async () => {
		const user = userEvent.setup();
		const { rerender } = render(header(ACTIVE_LEASE));
		await user.click(screen.getByRole("button", { name: "Renew Lease" }));
		await screen.findByRole("dialog", { name: /Renew/ });
		await user.keyboard("{Escape}");
		await waitFor(() =>
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
		);

		rerender(header({ ...ACTIVE_LEASE, end_date: "2031-06-30" }));
		await user.click(screen.getByRole("button", { name: "Renew Lease" }));

		const dialog = await screen.findByRole("dialog", { name: /Renew/ });
		expect(within(dialog).getByDisplayValue("2032-06-30")).toBeVisible();
	});

	it("Terminate Lease opens the row menu's confirmation", async () => {
		const user = userEvent.setup();
		render(header(ACTIVE_LEASE));

		await user.click(screen.getByRole("button", { name: "Terminate Lease" }));

		expect(
			await screen.findByRole("alertdialog", { name: "Terminate this lease?" }),
		).toBeVisible();
		expect(terminateMutation.mutateAsync).not.toHaveBeenCalled();
	});

	it("a confirmed terminate closes the dialog and hands focus to the lease heading", async () => {
		const user = userEvent.setup();
		const { rerender } = render(header(ACTIVE_LEASE));
		await user.click(screen.getByRole("button", { name: "Terminate Lease" }));
		const dialog = await screen.findByRole("alertdialog", {
			name: "Terminate this lease?",
		});

		await user.click(
			within(dialog).getByRole("button", { name: "Terminate Lease" }),
		);

		expect(terminateMutation.mutateAsync).toHaveBeenCalledWith(ACTIVE_LEASE.id);
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);

		// The invalidated detail refetches as terminated: the triggers go, and
		// focus lands on the heading, never on <body>.
		rerender(header({ ...ACTIVE_LEASE, lease_status: "terminated" }));
		const heading = screen.getByRole("heading", { level: 2 });
		await waitFor(() => expect(document.activeElement).toBe(heading));
		expect(
			screen.queryByRole("button", { name: "Terminate Lease" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Renew Lease" }),
		).not.toBeInTheDocument();
		// Radix's delayed return-focus to the removed trigger must not win.
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(document.activeElement).toBe(heading);
	});

	it("offers Signed on paper on a draft only", () => {
		const { rerender } = render(
			header({ ...ACTIVE_LEASE, lease_status: "draft" }),
		);
		expect(
			screen.getByRole("button", { name: "Signed on paper" }),
		).toBeInTheDocument();

		rerender(header(ACTIVE_LEASE));
		expect(
			screen.queryByRole("button", { name: "Signed on paper" }),
		).toBeNull();
	});
});
