/**
 * The late notice's data (66.5 ROLL-03; D-16, D-27, D-31, UI-17): one
 * `LateNoticeData` built from the lease, its ledger, the owner's profile, the
 * owner's today and the note. The dialog's React preview and
 * `buildLateNoticeHtml` (the PDF) both read it, so they cannot disagree.
 *
 * The lines are every non-voided charge due on or before the owner's today
 * with something left unpaid: rent, late fees, other charges, the opening
 * balance, and credits as negative lines. The total is the sum of their
 * unpaid amounts, and this is the one place that sum is taken (D-31). It
 * equals the rent roll's current-month Total owed less any charge due after
 * today: that charge is in the roll's month figures, but a notice never asks
 * for money that is not yet due.
 *
 * `rentIsLate` names the notice (66.5 review cycle 5): the ledger counts a
 * late fee or an owner-added charge as late too, so the notice can be offered
 * with no rent late, and it is then an unpaid balance notice.
 */

import { LEDGER_TYPE_LABELS } from "#components/ledger/ledger-table-row";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import type { LedgerEntryRow } from "#hooks/api/query-keys/rent-ledger-keys";
import { parseLocalYmd } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import {
	CENT_TOLERANCE,
	isLate,
	toLedgerScale,
	voidedEntryIds,
} from "#lib/ledger/ledger-math";
import type {
	LateNoticeData,
	LateNoticeLine,
} from "#lib/notices/late-rent-notice-html";
import type { UserProfile } from "#types/api-contracts";

/** The lease fields the notice reads (the lease detail query's row). */
export type LateNoticeLease = Pick<
	LeaseDetailRow,
	"late_fee_amount" | "grace_period_days" | "tenant" | "unit"
>;

/** The tenant as the lease header names them; one fallback when unnamed. */
export function lateNoticeTenantName(
	tenant: LateNoticeLease["tenant"],
): string {
	const parts = [tenant?.first_name, tenant?.last_name]
		.map((part) => part?.trim() ?? "")
		.filter((part) => part !== "");
	if (parts.length > 0) return parts.join(" ");
	return tenant?.name?.trim() || "Unnamed tenant";
}

/** A charge's due day: its due date, else the day it was entered. */
function dueDay(entry: LedgerEntryRow): string {
	return (entry.dueDate ?? entry.entryDate).slice(0, 10);
}

/**
 * The notice's lines: unpaid, non-voided charges due on or before `today`
 * (YYYY-MM-DD, the owner's day), oldest first. Receipts are never lines; a
 * credit is a negative line.
 */
function lateNoticeLines(
	entries: readonly LedgerEntryRow[],
	today: string,
): LateNoticeLine[] {
	const voided = voidedEntryIds(entries);
	return entries
		.filter(
			(entry) =>
				entry.kind === "charge" &&
				!voided.has(entry.id) &&
				dueDay(entry) <= today &&
				Math.abs(entry.amount - entry.receiptsSum) > CENT_TOLERANCE,
		)
		.map((entry) => ({
			description:
				entry.description ?? LEDGER_TYPE_LABELS[entry.type] ?? "Charge",
			dueDate: dueDay(entry),
			amount: entry.amount,
			unpaid: toLedgerScale(entry.amount - entry.receiptsSum),
		}))
		.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/**
 * Whether a non-voided rent charge is late on `today` (YYYY-MM-DD, the
 * owner's day) by the ledger's rule: `isLate` compares its `late_after` (due
 * date plus the lease's grace period) with today, as the ledger tab's badges
 * do. Such a charge is always one of the notice's lines: it is unpaid, and
 * its due date is on or before its `late_after`, so before today. A today
 * that does not parse finds no rent late.
 */
function rentChargeIsLate(
	entries: readonly LedgerEntryRow[],
	today: string,
): boolean {
	const day = parseLocalYmd(today);
	if (!day) return false;
	const voided = voidedEntryIds(entries);
	return entries.some(
		(entry) =>
			entry.kind === "charge" &&
			entry.type === "rent" &&
			!voided.has(entry.id) &&
			isLate(entry.amount - entry.receiptsSum, entry.lateAfter, day),
	);
}

export function buildLateNoticeData({
	lease,
	entries,
	profile,
	today,
	note,
}: {
	lease: LateNoticeLease;
	entries: readonly LedgerEntryRow[];
	profile: Pick<UserProfile, "full_name" | "email">;
	today: string;
	note: string;
}): LateNoticeData {
	const lines = lateNoticeLines(entries, today);
	const property = lease.unit?.property ?? null;
	const lateFeeAmount = lease.late_fee_amount;
	return {
		noticeDate: today,
		tenantName: lateNoticeTenantName(lease.tenant),
		propertyAddress: property?.address_line1?.trim() || property?.name || "",
		unitLabel: formatUnitLabel(lease.unit?.unit_number),
		ownerName: profile.full_name.trim() || null,
		ownerEmail: profile.email,
		lines,
		totalOwed: toLedgerScale(lines.reduce((sum, line) => sum + line.unpaid, 0)),
		rentIsLate: rentChargeIsLate(entries, today),
		lateFee:
			typeof lateFeeAmount === "number" && lateFeeAmount > 0
				? { amount: lateFeeAmount, graceDays: lease.grace_period_days ?? 0 }
				: null,
		note,
	};
}
