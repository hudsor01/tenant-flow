"use client";

/**
 * The rent roll's bulk bar and its two dialogs (fix list P3 UX-2, UX-3),
 * between the table card's heading and its table.
 *
 * - Mark paid (N) acts on the leases checked in the table; it is there, off,
 *   before any is checked, so the checkboxes say what they are for and the bar
 *   never shifts the table. How many are checked, and what they owe together,
 *   is announced as it changes.
 * - Start tracking all untracked leases needs no selection. The page offers it
 *   on the current month only, for the leases with no ledger at all: one whose
 *   ledger starts later also reads Not tracked, on any month before that
 *   start, and starting it again fails.
 * - Each action is absent when no lease on the roll can take it, and the bar
 *   with them.
 * - A dialog keeps the leases it opened with, so a refetch behind it never
 *   changes what the owner is confirming.
 * - After a run focus goes to the card's heading: the refetch can take the
 *   whole bar, the button that opened the dialog included. A cancel returns it
 *   to that button.
 */

import { CalendarPlus, ReceiptText } from "lucide-react";
import { type RefObject, useState } from "react";
import { Button } from "#components/ui/button";
import type { LeaseMonthBalance } from "#hooks/api/query-keys/rent-ledger-bulk-mutation-options";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import { formatCount } from "#lib/formatters/count";
import { formatCurrency } from "#lib/utils/currency";
import { MarkPaidDialog } from "./mark-paid-dialog";
import { balanceTotal } from "./rent-roll-bulk";
import { StartTrackingAllDialog } from "./start-tracking-all-dialog";

interface RentRollBulkActionsProps {
	/** The roll's month, `YYYY-MM`. */
	month: string;
	/** Whether any lease on the roll can be marked paid. */
	canMarkPaid: boolean;
	/** The leases checked in the table. */
	selected: readonly LeaseMonthBalance[];
	/** The leases Start tracking would start; empty to offer none. */
	untrackedLeaseIds: readonly string[];
	/** Where focus goes after a run: focusable, and outliving the bar. */
	headingRef: RefObject<HTMLElement | null>;
}

type OpenDialog =
	| { kind: "paid"; month: string; leases: readonly LeaseMonthBalance[] }
	| { kind: "track"; month: string; leaseIds: readonly string[] };

export function RentRollBulkActions({
	month,
	canMarkPaid,
	selected,
	untrackedLeaseIds,
	headingRef,
}: RentRollBulkActionsProps) {
	const [dialog, setDialog] = useState<OpenDialog | null>(null);
	const focusReturn = useDeleteFocusReturn(headingRef);
	const canStart = untrackedLeaseIds.length > 0;
	const close = () => setDialog(null);

	return (
		<>
			{canMarkPaid || canStart ? (
				<div
					role="group"
					aria-label="Bulk actions"
					className="flex flex-wrap items-center gap-2 px-6"
				>
					{canMarkPaid ? (
						<>
							<Button
								type="button"
								size="sm"
								disabled={selected.length === 0}
								onClick={() =>
									setDialog({ kind: "paid", month, leases: selected })
								}
							>
								<ReceiptText aria-hidden="true" className="size-4" />
								{`Mark paid (${selected.length})`}
							</Button>
							<p
								aria-live="polite"
								className="mb-0 text-sm text-muted-foreground"
							>
								{selected.length === 0
									? "Select leases to record their rent as received."
									: `${formatCount(selected.length, "lease")} selected, ${formatCurrency(balanceTotal(selected))}`}
							</p>
						</>
					) : null}
					{canStart ? (
						// The label wraps: on one line it is wider than the card at 320px.
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="h-auto max-w-full shrink whitespace-normal py-2 text-left sm:ml-auto"
							onClick={() =>
								setDialog({
									kind: "track",
									month,
									leaseIds: untrackedLeaseIds,
								})
							}
						>
							<CalendarPlus aria-hidden="true" className="size-4" />
							Start tracking all untracked leases
						</Button>
					) : null}
				</div>
			) : null}
			{dialog?.kind === "paid" ? (
				<MarkPaidDialog
					month={dialog.month}
					leases={dialog.leases}
					onClose={close}
					onConfirmed={focusReturn.markConfirmed}
					contentProps={focusReturn.contentProps}
				/>
			) : null}
			{dialog?.kind === "track" ? (
				<StartTrackingAllDialog
					month={dialog.month}
					leaseIds={dialog.leaseIds}
					onClose={close}
					onConfirmed={focusReturn.markConfirmed}
					contentProps={focusReturn.contentProps}
				/>
			) : null}
		</>
	);
}
