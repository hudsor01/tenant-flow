/**
 * The deposit letter's data (66.6 DEP-03), built from the lease, its deposit
 * entries and the owner's profile. A reversed entry and its reversal are left
 * out together, so the lines add up to the totals on the deposit card.
 */
import { lateNoticeTenantName } from "#components/notices/late-notice-data";
import type { DepositEntry } from "#hooks/api/query-keys/deposit-keys";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { toLedgerScale } from "#lib/ledger/ledger-math";
import type {
	DepositLetterData,
	DepositLetterLine,
} from "#lib/notices/deposit-letter-html";
import type { UserProfile } from "#types/api-contracts";
import { DEDUCTION_REASON_LABELS } from "./deduction-reasons";

function deductionLabel(entry: DepositEntry): string {
	const reason = entry.reason
		? DEDUCTION_REASON_LABELS[entry.reason]
		: "Deduction";
	const text = entry.description ? `${reason}: ${entry.description}` : reason;
	return entry.roomName ? `${text} (${entry.roomName})` : text;
}

function unitAddress(unit: LeaseDetailRow["unit"]): string {
	const property = unit?.property;
	return [
		property?.address_line1.trim() || property?.name,
		formatUnitLabel(unit?.unit_number),
		property?.city.trim(),
		property?.state.trim(),
	]
		.filter(Boolean)
		.join(", ");
}

export function buildDepositLetterData({
	lease,
	entries,
	movedOutOn,
	profile,
	today,
	note,
}: {
	lease: Pick<LeaseDetailRow, "tenant" | "unit">;
	entries: readonly DepositEntry[];
	movedOutOn: string | null;
	profile: Pick<UserProfile, "full_name" | "email">;
	/** The owner's day, YYYY-MM-DD. */
	today: string;
	note: string;
}): DepositLetterData {
	const reversed = new Set(entries.map((entry) => entry.reversesId));
	const linesOf = (
		kind: DepositEntry["kind"],
		label: (entry: DepositEntry) => string,
	): DepositLetterLine[] =>
		entries
			.filter(
				(entry) =>
					entry.kind === kind &&
					entry.reversesId === null &&
					!reversed.has(entry.id),
			)
			.map((entry) => ({
				id: entry.id,
				label: label(entry),
				date: entry.entryDate,
				amount: Math.abs(entry.amount),
			}))
			.sort((a, b) => a.date.localeCompare(b.date));
	const total = (lines: readonly DepositLetterLine[]) =>
		toLedgerScale(lines.reduce((sum, line) => sum + line.amount, 0));

	const received = total(linesOf("received", () => ""));
	const deductions = linesOf("deduction", deductionLabel);
	const returns = linesOf("returned", (entry) =>
		entry.description
			? `Returned to you: ${entry.description}`
			: "Returned to you",
	);
	const totalDeducted = total(deductions);
	const totalReturned = total(returns);
	return {
		letterDate: today,
		tenantName: lateNoticeTenantName(lease.tenant),
		propertyAddress: unitAddress(lease.unit),
		ownerName: profile.full_name.trim() || null,
		ownerEmail: profile.email,
		movedOutOn,
		received,
		deductions,
		totalDeducted,
		returns,
		totalReturned,
		balance: toLedgerScale(received - totalDeducted - totalReturned),
		note,
	};
}
