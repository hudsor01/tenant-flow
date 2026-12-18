/**
 * 66.5-21, UI-SPEC S6: the late notice dialog.
 *
 * Pins the copy, the preview built from the same data as the PDF (UI-17),
 * the notice's names by its kind (late rent only when a rent line is late,
 * else an unpaid balance: title, heading, file names, vault title and the
 * send's rentIsLate; 66.5 review cycle 5), the three actions (Download, Save
 * only, Save and email), the resend confirm (UI-20), the saved-but-not-
 * emailed state that emails the saved document without a second upload
 * (UI-21), each refusal's toast, the one-action-at-a-time guard (two sends
 * would email the tenant twice, 66.5-12), the loading, error and nothing-owed
 * states (loading and nothing owed under the neutral `Late notice`), the
 * focus return to the button that opened it when its note field took focus
 * as it mounted (66.5-24), and the deleted lease (lease_not_found): the lease
 * and the rent roll refreshed, and focus on the caller's returnFocusTo (66.5
 * review cycle 6).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient, queryOptions } from "@tanstack/react-query";
import {
	render as rtlRender,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import type { LedgerEntryRow } from "#hooks/api/query-keys/rent-ledger-keys";
import { rentRollKeys } from "#hooks/api/query-keys/rent-roll-keys";
import { PaywallError } from "#hooks/api/query-keys/report-keys";
import { TenantNoticeError } from "#hooks/api/query-keys/tenant-notice-keys";
import { buildLateNoticeHtml } from "#lib/notices/late-rent-notice-html";
import { expectAvailable } from "#test/utils/availability";
import { createTestWrapper, render } from "#test/utils/test-render";
import { buildLateNoticeData } from "../late-notice-data";
import { LateNoticeDialog } from "../late-notice-dialog";

const LEASE_ID = "3c4d5e6f-0000-4000-8000-000000000001";
const DOCUMENT_ID = "4d5e6f70-0000-4000-8000-000000000001";
const TODAY = "2026-12-14";

const mocks = vi.hoisted(() => ({
	lease: vi.fn(),
	entries: vi.fn(),
	latest: vi.fn(),
	profile: {
		data: { full_name: "Rita Owner", email: "rita@example.com" } as
			| { full_name: string; email: string }
			| undefined,
		isError: false,
		refetch: vi.fn(),
	},
	upload: vi.fn(),
	send: vi.fn(),
	fetchPdf: vi.fn(),
	downloadBlob: vi.fn(),
	toastSuccess: vi.fn(),
	toastError: vi.fn(),
	handleMutationError: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({ createClient: () => ({}) }));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-14",
}));

vi.mock("#hooks/api/use-profile", () => ({
	useProfile: () => mocks.profile,
}));

vi.mock("#hooks/api/query-keys/lease-keys", () => ({
	leaseQueries: {
		detail: (id: string) =>
			queryOptions({
				queryKey: ["leases", "detail", id],
				queryFn: () => mocks.lease(),
			}),
	},
}));

vi.mock("#hooks/api/query-keys/rent-ledger-keys", () => ({
	rentLedgerQueries: {
		entries: (id: string) =>
			queryOptions({
				queryKey: ["rent-ledger", id, "entries"],
				queryFn: () => mocks.entries(),
			}),
	},
}));

vi.mock("#hooks/api/query-keys/tenant-notice-keys", async (importActual) => {
	const actual =
		await importActual<
			typeof import("#hooks/api/query-keys/tenant-notice-keys")
		>();
	return {
		...actual,
		tenantNoticeQueries: {
			latest: (leaseId: string, periodMonth: string) =>
				queryOptions({
					queryKey: actual.tenantNoticeKeys.latest(leaseId, periodMonth),
					queryFn: () => mocks.latest(leaseId, periodMonth),
				}),
		},
		tenantNoticeMutations: {
			send: () => ({
				mutationKey: ["mutations", "tenantNotices", "send"],
				mutationFn: mocks.send,
			}),
		},
	};
});

vi.mock("#hooks/api/query-keys/document-keys", async (importActual) => ({
	...(await importActual<
		typeof import("#hooks/api/query-keys/document-keys")
	>()),
	documentMutations: {
		upload: () => ({
			mutationKey: ["mutations", "documents", "upload"],
			mutationFn: mocks.upload,
		}),
	},
}));

vi.mock("#hooks/api/use-report-mutations", () => ({
	fetchPdfFromHtml: mocks.fetchPdf,
}));

vi.mock("#lib/reports/download-blob", () => ({
	downloadBlob: mocks.downloadBlob,
}));

vi.mock("sonner", () => ({
	toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

vi.mock("#lib/mutation-error-handler", async (importActual) => ({
	...(await importActual<typeof import("#lib/mutation-error-handler")>()),
	handleMutationError: mocks.handleMutationError,
}));

function charge(
	id: string,
	type: string,
	amount: number,
	dueDate: string,
	receiptsSum: number,
): LedgerEntryRow {
	return {
		id,
		kind: "charge",
		type,
		amount,
		entryDate: dueDate,
		dueDate,
		lateAfter: dueDate,
		description: null,
		method: null,
		reversesId: null,
		chargeId: null,
		receiptsSum,
		createdAt: null,
	};
}

const ENTRIES: LedgerEntryRow[] = [
	charge("rent", "rent", 1500, "2026-12-01", 500),
	charge("fee", "late_fee", 50, "2026-12-06", 0),
];

/** The rent paid in full; the only late line is an owner-added charge. */
const BALANCE_ENTRIES: LedgerEntryRow[] = [
	charge("rent", "rent", 1500, "2026-12-01", 1500),
	charge("carpet", "manual_charge", 75, "2026-12-03", 0),
];

function leaseRow(tenantEmail: string | null = "ada@example.com") {
	return {
		id: LEASE_ID,
		late_fee_amount: 50,
		grace_period_days: 3,
		tenant: {
			id: "t1",
			name: "Ada Lane",
			first_name: "Ada",
			last_name: "Lane",
			email: tenantEmail,
		},
		unit: {
			id: "u1",
			unit_number: "4B",
			bedrooms: 2,
			bathrooms: 1,
			square_feet: 800,
			property_id: "p1",
			property: {
				name: "Maple Court",
				address_line1: "12 Maple St",
				city: "Springfield",
				state: "IL",
			},
		},
	} satisfies Pick<
		LeaseDetailRow,
		"id" | "late_fee_amount" | "grace_period_days" | "tenant" | "unit"
	>;
}

const PDF = new Blob(["%PDF-1.7"], { type: "application/pdf" });

function deferred<T>() {
	let resolve: (value: T) => void = () => undefined;
	const promise = new Promise<T>((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

const onOpenChange = vi.fn();

function renderDialog() {
	return render(
		<LateNoticeDialog open onOpenChange={onOpenChange} leaseId={LEASE_ID} />,
	);
}

async function ready() {
	return screen
		.findByRole("button", { name: "Download PDF" })
		.then(async (button) => {
			await waitFor(() => expectAvailable(button));
			return button;
		});
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.lease.mockResolvedValue(leaseRow());
	mocks.entries.mockResolvedValue(ENTRIES);
	mocks.latest.mockResolvedValue(null);
	mocks.profile.data = { full_name: "Rita Owner", email: "rita@example.com" };
	mocks.profile.isError = false;
	mocks.fetchPdf.mockResolvedValue(PDF);
	mocks.upload.mockResolvedValue({ id: DOCUMENT_ID });
	mocks.send.mockResolvedValue({
		noticeId: "n1",
		emailedAt: "2026-12-14T16:00:00Z",
	});
});

/**
 * The dialog behind a button that opens it, as the Ledger tab and the rent
 * roll do. `returnTarget` passes the heading as its returnFocusTo, as the
 * rent roll passes its table card's; `showOpener={false}` takes the button
 * away, as a roll refetch takes a row that is no longer late.
 */
function OpenedFromButton({
	returnTarget = false,
	showOpener = true,
}: {
	returnTarget?: boolean;
	showOpener?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const headingRef = useRef<HTMLHeadingElement>(null);
	return (
		<>
			<h2 ref={headingRef} tabIndex={-1}>
				December 2026
			</h2>
			{showOpener ? (
				<button type="button" onClick={() => setOpen(true)}>
					Send late notice
				</button>
			) : null}
			<LateNoticeDialog
				open={open}
				onOpenChange={setOpen}
				leaseId={LEASE_ID}
				{...(returnTarget ? { returnFocusTo: headingRef } : {})}
			/>
		</>
	);
}

describe("LateNoticeDialog", () => {
	it("returns focus to the button that opened it when the note field took focus as it mounted (66.5-24)", async () => {
		// The lease page has the lease and its ledger cached, so the note field
		// mounts with the dialog and takes focus before Radix's FocusScope looks.
		// The lease and its ledger are cached and fresh, so neither is fetched
		// while it opens (only the notice history is).
		const { Wrapper, queryClient } = createTestWrapper(
			new QueryClient({
				defaultOptions: {
					queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
				},
			}),
		);
		queryClient.setQueryData(["leases", "detail", LEASE_ID], leaseRow());
		queryClient.setQueryData(["rent-ledger", LEASE_ID, "entries"], ENTRIES);
		const user = userEvent.setup();
		rtlRender(<OpenedFromButton />, { wrapper: Wrapper });

		const opener = screen.getByRole("button", { name: "Send late notice" });
		await user.click(opener);
		expect(
			screen.getByLabelText("Note to your tenant (optional)"),
		).toHaveFocus();
		expect(mocks.lease).not.toHaveBeenCalled();
		expect(mocks.entries).not.toHaveBeenCalled();

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(opener).toHaveFocus());
	});

	it("opens on the note field, with the title and the not-a-legal-notice description", async () => {
		renderDialog();
		const dialog = await screen.findByRole("dialog");
		expect(
			await within(dialog).findByRole("heading", { name: "Late rent notice" }),
		).toBeInTheDocument();
		const note = await screen.findByLabelText("Note to your tenant (optional)");
		await waitFor(() => expect(note).toHaveFocus());
		expect(note).toHaveAttribute("maxlength", "1000");
		expect(dialog).toHaveAccessibleDescription(
			"Ada Lane, Maple Court, Unit 4B. A reminder of the balance owed as of Dec 14, 2026, from you to your tenant. It is not a legal notice.",
		);
	});

	it("previews each line and the total, updates the note live, and never injects HTML", async () => {
		const user = userEvent.setup();
		renderDialog();
		const preview = await screen.findByRole("region", {
			name: "Notice of Late Rent",
		});
		expect(within(preview).getByText("Rent")).toBeInTheDocument();
		expect(within(preview).getByText("Late fee")).toBeInTheDocument();
		expect(within(preview).getByText("$1,000.00")).toBeInTheDocument();
		const total = within(preview).getByText("Total owed").closest("tr");
		expect(total).toHaveTextContent("$1,050.00");
		expect(
			within(preview).getByText(
				"Your lease provides for a late fee of $50 after a 3-day grace period.",
			),
		).toBeInTheDocument();
		expect(
			within(preview).getByText(
				"This is a reminder of an unpaid balance under your lease. It is not a legal notice.",
			),
		).toBeInTheDocument();

		await user.type(
			screen.getByLabelText("Note to your tenant (optional)"),
			"<b>Call me</b>",
		);
		expect(within(preview).getByText("<b>Call me</b>")).toBeInTheDocument();
		expect(preview.querySelector("b, iframe")).toBeNull();

		for (const file of ["late-notice-dialog.tsx", "late-notice-preview.tsx"]) {
			const source = readFileSync(
				join(process.cwd(), "src/components/notices", file),
				"utf8",
			);
			expect(source).not.toMatch(/dangerouslySetInnerHTML|<iframe/);
		}
	});

	it("downloads the PDF of the same data, named for the month, and stays open", async () => {
		const user = userEvent.setup();
		renderDialog();
		await user.click(await ready());

		await waitFor(() => expect(mocks.downloadBlob).toHaveBeenCalled());
		const expected = buildLateNoticeHtml(
			buildLateNoticeData({
				lease: leaseRow(),
				entries: ENTRIES,
				profile: { full_name: "Rita Owner", email: "rita@example.com" },
				today: TODAY,
				note: "",
			}),
		);
		expect(mocks.fetchPdf).toHaveBeenCalledWith(
			expected,
			"late-rent-notice-2026-12.pdf",
		);
		expect(mocks.downloadBlob).toHaveBeenCalledWith(
			PDF,
			"late-rent-notice-2026-12.pdf",
		);
		expect(mocks.toastSuccess).toHaveBeenCalledWith("Notice downloaded");
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(mocks.upload).not.toHaveBeenCalled();
	});

	it("saves only: uploads to the lease's documents and closes without emailing", async () => {
		const user = userEvent.setup();
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save only" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.upload).toHaveBeenCalledTimes(1);
		const [input] = mocks.upload.mock.calls[0] ?? [];
		expect(input).toMatchObject({
			entityType: "lease",
			entityId: LEASE_ID,
			mimeType: "application/pdf",
			category: "other",
			title: "Late rent notice for December 2026",
		});
		expect(input.file).toBeInstanceOf(File);
		expect(input.file.name).toBe("late-rent-notice-2026-12.pdf");
		expect(input.file.type).toBe("application/pdf");
		expect(mocks.toastSuccess).toHaveBeenCalledWith(
			"Notice saved to Documents",
		);
		expect(mocks.send).not.toHaveBeenCalled();
	});

	it("saves and emails: uploads, then sends the saved document, then closes", async () => {
		const user = userEvent.setup();
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.send.mock.calls[0]?.[0]).toEqual({
			leaseId: LEASE_ID,
			documentId: DOCUMENT_ID,
			periodMonth: "2026-12-01",
			totalOwed: 1050,
			rentIsLate: true,
			resend: false,
		});
		expect(mocks.upload.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.send.mock.invocationCallOrder[0] ?? 0,
		);
		expect(mocks.toastSuccess).toHaveBeenCalledWith(
			"Notice emailed to Ada Lane",
			{ description: "A copy is saved in Documents." },
		);
	});

	it("names a notice with no rent late an unpaid balance: title, heading, files, vault title and send", async () => {
		const user = userEvent.setup();
		mocks.entries.mockResolvedValue(BALANCE_ENTRIES);
		renderDialog();
		await ready();
		const dialog = screen.getByRole("dialog", {
			name: "Unpaid balance notice",
		});
		expect(
			within(dialog).getByRole("region", { name: "Notice of Unpaid Balance" }),
		).toBeInTheDocument();
		expect(dialog).not.toHaveTextContent(/late rent/i);

		await user.click(screen.getByRole("button", { name: "Download PDF" }));
		await waitFor(() =>
			expect(mocks.downloadBlob).toHaveBeenCalledWith(
				PDF,
				"unpaid-balance-notice-2026-12.pdf",
			),
		);
		expect(mocks.fetchPdf).toHaveBeenCalledWith(
			expect.stringContaining("<h1>Notice of Unpaid Balance</h1>"),
			"unpaid-balance-notice-2026-12.pdf",
		);
		await ready();

		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		const [input] = mocks.upload.mock.calls[0] ?? [];
		expect(input).toMatchObject({
			title: "Unpaid balance notice for December 2026",
		});
		expect(input.file.name).toBe("unpaid-balance-notice-2026-12.pdf");
		expect(mocks.send.mock.calls[0]?.[0]).toEqual({
			leaseId: LEASE_ID,
			documentId: DOCUMENT_ID,
			periodMonth: "2026-12-01",
			totalOwed: 75,
			rentIsLate: false,
			resend: false,
		});
	});

	it("never sends when the upload fails, and the save failure goes to the handler", async () => {
		const user = userEvent.setup();
		const failure = new Error("storage refused");
		mocks.upload.mockRejectedValue(failure);
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));

		await waitFor(() =>
			expect(mocks.handleMutationError).toHaveBeenCalledWith(
				failure,
				"Save notice",
			),
		);
		expect(mocks.send).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it("toasts a failed render without its message and saves nothing", async () => {
		const user = userEvent.setup();
		mocks.fetchPdf.mockRejectedValue(new Error("TypeError: stirling 500"));
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save only" }));

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				"Couldn't create the notice",
				expect.objectContaining({ description: expect.any(String) }),
			),
		);
		expect(mocks.upload).not.toHaveBeenCalled();
	});

	it("disables every action while a send runs, and a second click does nothing", async () => {
		const user = userEvent.setup();
		const pendingSend = deferred<{ noticeId: string; emailedAt: string }>();
		mocks.send.mockReturnValue(pendingSend.promise);
		renderDialog();
		await ready();
		const primary = screen.getByRole("button", { name: "Save and email" });
		await user.click(primary);

		await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
		const running = screen.getByRole("button", {
			name: "Saving and emailing...",
		});
		// aria-disabled, not disabled: the running button keeps focus.
		for (const button of [
			running,
			screen.getByRole("button", { name: "Download PDF" }),
			screen.getByRole("button", { name: "Save only" }),
		]) {
			expect(button).toHaveAttribute("aria-disabled", "true");
		}
		expect(running).toHaveFocus();
		await user.click(running);
		await user.click(screen.getByRole("button", { name: "Save only" }));
		expect(mocks.send).toHaveBeenCalledTimes(1);
		expect(mocks.upload).toHaveBeenCalledTimes(1);

		// Not dismissible until the send ends: its close must not land on
		// another dialog opened meanwhile.
		expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
		await user.keyboard("{Escape}");
		expect(onOpenChange).not.toHaveBeenCalled();

		pendingSend.resolve({ noticeId: "n1", emailedAt: "2026-12-14T16:00:00Z" });
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.send).toHaveBeenCalledTimes(1);
	});

	it("names an earlier email this month and asks before a second one", async () => {
		const user = userEvent.setup();
		mocks.latest.mockResolvedValue({
			id: "n0",
			emailStatus: "sent",
			emailedAt: "2026-12-10T15:00:00Z",
			documentId: "d0",
			createdAt: "2026-12-10T14:59:58Z",
		});
		renderDialog();
		await ready();
		expect(
			await screen.findByText(
				"Late notice for December 2026 emailed on Dec 10, 2026.",
			),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Save and email" }));
		const confirm = await screen.findByRole("alertdialog");
		expect(
			within(confirm).getByRole("heading", {
				name: "Email this notice again?",
			}),
		).toBeInTheDocument();
		expect(confirm).toHaveTextContent(
			"Ada Lane was emailed a late notice for December 2026 on Dec 10, 2026. Send another email with a new copy?",
		);
		await user.click(
			within(confirm).getByRole("button", { name: "Don't send" }),
		);
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
		expect(mocks.upload).not.toHaveBeenCalled();
		expect(mocks.send).not.toHaveBeenCalled();

		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await user.click(
			within(await screen.findByRole("alertdialog")).getByRole("button", {
				name: "Email again",
			}),
		);
		await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
		expect(mocks.send.mock.calls[0]?.[0]).toMatchObject({ resend: true });
	});

	it("returns focus to the running primary after Email again (S6 focus)", async () => {
		const user = userEvent.setup();
		const pendingSend = deferred<{ noticeId: string; emailedAt: string }>();
		mocks.send.mockReturnValue(pendingSend.promise);
		mocks.latest.mockResolvedValue({
			id: "n0",
			emailStatus: "sent",
			emailedAt: "2026-12-10T15:00:00Z",
			documentId: "d0",
			createdAt: "2026-12-10T14:59:58Z",
		});
		renderDialog();
		await ready();
		await screen.findByText(
			"Late notice for December 2026 emailed on Dec 10, 2026.",
		);
		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await user.click(
			within(await screen.findByRole("alertdialog")).getByRole("button", {
				name: "Email again",
			}),
		);
		await waitFor(() =>
			expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
		);
		expect(
			screen.getByRole("button", { name: "Saving and emailing..." }),
		).toHaveFocus();
		pendingSend.resolve({ noticeId: "n1", emailedAt: "2026-12-14T16:00:00Z" });
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	it("shows the saved notice after a refused email: note fixed, no second save", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValueOnce(
			new TenantNoticeError("email_suppressed", 422),
		);
		const { rerender } = renderDialog();
		await ready();
		const note = screen.getByLabelText("Note to your tenant (optional)");
		await user.type(note, "Call me on Friday");
		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await screen.findByText("Saved to Documents. The email wasn't sent.");

		// The note is the saved one: editing it would change the preview but
		// never the PDF the primary emails.
		expect(note).toHaveAttribute("readonly");
		expect(note).toHaveValue("Call me on Friday");
		await user.type(note, " and Monday");
		expect(note).toHaveValue("Call me on Friday");
		expect(
			screen.getByText("Saved on the notice above your name."),
		).toBeInTheDocument();

		// Already in Documents: no Save only, so no duplicate upload.
		expect(screen.queryByRole("button", { name: "Save only" })).toBeNull();
		expect(mocks.upload).toHaveBeenCalledTimes(1);

		// The live inputs change (the owner's name on the profile); a download
		// re-renders the saved notice's HTML (the input the upload used), never
		// the live profile or ledger.
		mocks.profile.data = {
			full_name: "Renamed Owner",
			email: "rita@example.com",
		};
		rerender(
			<LateNoticeDialog open onOpenChange={onOpenChange} leaseId={LEASE_ID} />,
		);
		await user.click(screen.getByRole("button", { name: "Download PDF" }));
		await waitFor(() => expect(mocks.fetchPdf).toHaveBeenCalledTimes(2));
		expect(mocks.fetchPdf.mock.calls[1]?.[0]).toBe(
			mocks.fetchPdf.mock.calls[0]?.[0],
		);
		expect(String(mocks.fetchPdf.mock.calls[1]?.[0])).not.toContain(
			"Renamed Owner",
		);
	});

	it("keeps a saved notice when the email is refused and emails it without a second upload", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValueOnce(
			new TenantNoticeError("email_suppressed", 422),
		);
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith("Can't email this tenant", {
				description:
					"Email to this tenant's address can't be delivered right now. Download the notice and deliver it yourself.",
			}),
		);
		expect(
			screen.getByText("Saved to Documents. The email wasn't sent."),
		).toBeInTheDocument();
		expect(onOpenChange).not.toHaveBeenCalled();
		const savedAlert = screen
			.getByText("Saved to Documents. The email wasn't sent.")
			.closest("[data-slot=alert]");
		expect(savedAlert?.className).toContain("[&>svg]:text-success-text");
		expect(savedAlert?.className).not.toContain("[&>svg]:text-current");

		await user.click(
			await screen.findByRole("button", { name: "Email saved notice" }),
		);
		await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
		expect(mocks.send.mock.calls[1]?.[0]).toMatchObject({
			documentId: DOCUMENT_ID,
			resend: false,
		});
		expect(mocks.upload).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	it.each([
		[
			"no_tenant_email",
			422,
			"This tenant has no email address",
			"Add one on the tenant's page, or download the notice and deliver it yourself.",
		],
		[
			"rate_limited",
			429,
			"Daily email limit reached",
			"You can email up to 20 notices a day. Try again tomorrow, or download the notice.",
		],
	] as const)(
		"maps %s to its toast",
		async (code, status, title, description) => {
			const user = userEvent.setup();
			mocks.send.mockRejectedValue(new TenantNoticeError(code, status));
			renderDialog();
			await ready();
			await user.click(screen.getByRole("button", { name: "Save and email" }));
			await waitFor(() =>
				expect(mocks.toastError).toHaveBeenCalledWith(title, { description }),
			);
			expect(mocks.handleMutationError).not.toHaveBeenCalled();
		},
	);

	it.each([
		["invalid_document", 422],
		["not_found", 404],
	] as const)(
		"drops a saved notice the server cannot attach (%s), so the next try saves a new copy",
		async (code, status) => {
			const user = userEvent.setup();
			mocks.send.mockRejectedValueOnce(new TenantNoticeError(code, status));
			renderDialog();
			await ready();
			await user.click(screen.getByRole("button", { name: "Save and email" }));
			await waitFor(() =>
				expect(mocks.toastError).toHaveBeenCalledWith(
					"Couldn't attach the saved notice",
					{
						description:
							"Save and email again to make a new copy, or download the notice.",
					},
				),
			);
			expect(
				screen.queryByText("Saved to Documents. The email wasn't sent."),
			).toBeNull();
			await user.click(
				await screen.findByRole("button", { name: "Save and email" }),
			);
			await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
			expect(mocks.upload).toHaveBeenCalledTimes(2);
			expect(mocks.handleMutationError).not.toHaveBeenCalled();
		},
	);

	it("closes on a deleted lease (lease_not_found) without a second upload, refreshing the lease and the rent roll", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValueOnce(
			new TenantNoticeError("lease_not_found", 404),
		);
		// gcTime Infinity: the roll month below has no observer, and would be
		// collected before it is read.
		const { Wrapper, queryClient } = createTestWrapper(
			new QueryClient({
				defaultOptions: {
					queries: { retry: false, gcTime: Infinity },
					mutations: { retry: false },
				},
			}),
		);
		// A month of the rent roll the owner viewed, its row still offering the
		// send: invalidated, and refetched when the roll is next on screen.
		const rollMonth = rentRollKeys.month("2026-12", TODAY);
		queryClient.setQueryData(rollMonth, "December's roll, as cached");
		rtlRender(
			<LateNoticeDialog open onOpenChange={onOpenChange} leaseId={LEASE_ID} />,
			{ wrapper: Wrapper },
		);
		await ready();
		// The lease's refetch (the dialog still observes it) never settles here,
		// so its state still reads invalidated at the end.
		mocks.lease.mockReturnValue(new Promise(() => undefined));
		await user.click(screen.getByRole("button", { name: "Save and email" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.toastError).toHaveBeenCalledWith("This lease was deleted", {
			description: "The notice is saved in Documents. It wasn't emailed.",
		});
		expect(mocks.toastError).toHaveBeenCalledTimes(1);
		expect(mocks.upload).toHaveBeenCalledTimes(1);
		expect(mocks.send).toHaveBeenCalledTimes(1);
		expect(mocks.handleMutationError).not.toHaveBeenCalled();
		// The lease page then shows the lease deleted and the roll drops it, so
		// neither offers the send again.
		expect(
			queryClient.getQueryState(["leases", "detail", LEASE_ID])?.isInvalidated,
		).toBe(true);
		expect(mocks.lease).toHaveBeenCalledTimes(2);
		expect(queryClient.getQueryState(rollMonth)?.isInvalidated).toBe(true);
	});

	it("puts focus on the caller's returnFocusTo when it closes on a deleted lease, not on the opener the refetch takes away (S6 focus)", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValueOnce(
			new TenantNoticeError("lease_not_found", 404),
		);
		render(<OpenedFromButton returnTarget />);
		const heading = screen.getByRole("heading", { name: "December 2026" });
		const opener = screen.getByRole("button", { name: "Send late notice" });
		await user.click(opener);
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));

		// The opener is still on the page here, so DialogContent's own return
		// would have chosen it: the heading has focus by the lease_not_found
		// path alone.
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(heading).toHaveFocus());
	});

	it("returns focus to the opener when it closes on a deleted lease with no returnFocusTo (the Ledger tab)", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValueOnce(
			new TenantNoticeError("lease_not_found", 404),
		);
		render(<OpenedFromButton />);
		const opener = screen.getByRole("button", { name: "Send late notice" });
		await user.click(opener);
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(opener).toHaveFocus());
	});

	it("falls back to returnFocusTo on any close once the opener has left the page (a roll refetch took its row)", async () => {
		const user = userEvent.setup();
		const { rerender } = render(<OpenedFromButton returnTarget />);
		const heading = screen.getByRole("heading", { name: "December 2026" });
		await user.click(screen.getByRole("button", { name: "Send late notice" }));
		await ready();
		rerender(<OpenedFromButton returnTarget showOpener={false} />);
		expect(screen.queryByText("Send late notice")).toBeNull();

		await user.keyboard("{Escape}");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(heading).toHaveFocus());
	});

	it("shows the Upgrade toast on a plan 402 and keeps the saved state", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValue(
			new PaywallError(
				"x",
				"/billing/plans?source=tenant_notice_gate",
				"tenant_notice",
				"plan",
			),
		);
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith("Upgrade required", {
				description:
					"Emailing notices to tenants is on the Growth and Max plans. The notice is saved in Documents, and you can still download it.",
				action: { label: "Upgrade", onClick: expect.any(Function) },
			}),
		);
		expect(
			screen.getByText("Saved to Documents. The email wasn't sent."),
		).toBeInTheDocument();
	});

	it("shows the billing toast on a subscription_inactive 402 and keeps the saved state", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValue(
			new PaywallError(
				"x",
				"/settings?tab=billing",
				"tenant_notice",
				"subscription_inactive",
			),
		);
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith("Billing needs attention", {
				description:
					"Update your billing to email notices to tenants. The notice is saved in Documents, and you can still download it.",
				action: { label: "Billing Settings", onClick: expect.any(Function) },
			}),
		);
		expect(mocks.toastError).not.toHaveBeenCalledWith(
			"Upgrade required",
			expect.anything(),
		);
		expect(
			screen.getByText("Saved to Documents. The email wasn't sent."),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Email saved notice" }),
		).toBeInTheDocument();
	});

	it("opens the resend confirm on a 409 race and resends the saved document", async () => {
		const user = userEvent.setup();
		mocks.send.mockRejectedValueOnce(
			new TenantNoticeError("already_sent", 409, "2026-12-14T10:00:00Z"),
		);
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));
		const confirm = await screen.findByRole("alertdialog");
		expect(confirm).toHaveTextContent("on Dec 14, 2026");
		await user.click(
			within(confirm).getByRole("button", { name: "Email again" }),
		);
		await waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(2));
		expect(mocks.send.mock.calls[1]?.[0]).toMatchObject({
			documentId: DOCUMENT_ID,
			resend: true,
		});
		expect(mocks.upload).toHaveBeenCalledTimes(1);
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it("routes any other send failure through the shared handler", async () => {
		const user = userEvent.setup();
		const failure = new TenantNoticeError(null, 500);
		mocks.send.mockRejectedValue(failure);
		renderDialog();
		await ready();
		await user.click(screen.getByRole("button", { name: "Save and email" }));
		await waitFor(() =>
			expect(mocks.handleMutationError).toHaveBeenCalledWith(
				failure,
				"Email notice",
			),
		);
	});

	it("offers no email without a tenant address and says how to deliver it", async () => {
		mocks.lease.mockResolvedValue(leaseRow(null));
		renderDialog();
		await ready();
		expect(
			screen.getByText(
				"This tenant has no email address. Save or download the notice and deliver it yourself.",
			),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Save and email" }),
		).not.toBeInTheDocument();
		expectAvailable(screen.getByRole("button", { name: "Save only" }));
	});

	it("names the delivery address and the reply-to with a tenant email", async () => {
		renderDialog();
		await ready();
		expect(
			screen.getByText(
				"Save and email sends the PDF to ada@example.com. Replies go to rita@example.com.",
			),
		).toBeInTheDocument();
	});

	it("says nothing is owed today and offers no action, under the neutral title", async () => {
		mocks.entries.mockResolvedValue([
			charge("rent", "rent", 1500, "2026-12-01", 1500),
			charge("later", "manual_charge", 40, "2026-12-20", 0),
		]);
		renderDialog();
		expect(
			await screen.findByText("Nothing is owed on this lease today."),
		).toBeInTheDocument();
		// No rent is late, but there is no unpaid balance to name either.
		expect(
			screen.getByRole("dialog", { name: "Late notice" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Download PDF" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByLabelText("Note to your tenant (optional)"),
		).not.toBeInTheDocument();
	});

	it("keeps the neutral title when a credit cancels late rent, as nothing is owed", async () => {
		// The rent is late (rentIsLate), and a credit brings the total to zero:
		// two lines, so it is the total, not an empty list, that owes nothing.
		mocks.entries.mockResolvedValue([
			charge("rent", "rent", 1500, "2026-12-01", 0),
			charge("credit", "credit", -1500, "2026-12-05", 0),
		]);
		renderDialog();
		expect(
			await screen.findByText("Nothing is owed on this lease today."),
		).toBeInTheDocument();
		expect(
			screen.getByRole("dialog", { name: "Late notice" }),
		).toBeInTheDocument();
	});

	it("shows the load error with Try again, and the footer disabled, when the ledger fails", async () => {
		const user = userEvent.setup();
		mocks.entries.mockRejectedValueOnce(new Error("boom"));
		renderDialog();
		expect(
			await screen.findByText("Couldn't load this notice's details."),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Save only" })).toBeDisabled();
		expect(screen.queryByText("boom")).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Try again" }));
		await ready();
		expect(mocks.entries).toHaveBeenCalledTimes(2);
	});

	it("shows the same load error when only the owner's profile fails, and Try again refetches it", async () => {
		const user = userEvent.setup();
		mocks.profile.isError = true;
		renderDialog();
		expect(
			await screen.findByText("Couldn't load this notice's details."),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Try again" }));
		expect(mocks.profile.refetch).toHaveBeenCalledTimes(1);
		expect(mocks.entries).toHaveBeenCalledTimes(1);
		expect(mocks.lease).toHaveBeenCalledTimes(1);
	});

	it("disables the footer while the ledger loads, under the neutral title until the notice's kind is known", async () => {
		const pendingEntries = deferred<LedgerEntryRow[]>();
		mocks.entries.mockReturnValue(pendingEntries.promise);
		renderDialog();
		expect(
			await screen.findByRole("button", { name: "Download PDF" }),
		).toBeDisabled();
		expect(screen.getByRole("button", { name: "Save only" })).toBeDisabled();
		expect(
			screen.getByRole("dialog", { name: "Late notice" }),
		).toBeInTheDocument();
		pendingEntries.resolve(ENTRIES);
		await ready();
		expect(
			screen.getByRole("dialog", { name: "Late rent notice" }),
		).toBeInTheDocument();
	});
});
