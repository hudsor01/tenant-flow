import { format, parseISO } from "date-fns";
import type { LedgerEntry } from "#lib/ledger/ledger-math";

const CHARGE_TYPE_LABELS: Record<string, string> = {
	rent: "Rent",
	late_fee: "Late fee",
	manual_charge: "Other charge",
	opening: "Opening balance",
	credit: "Credit",
};

/** "Rent July 2026" / "Late fee Jul 3, 2026" — the period the charge covers. */
export function chargePeriodLabel(
	charge: Pick<LedgerEntry, "type" | "entryDate">,
): string {
	const typeLabel = CHARGE_TYPE_LABELS[charge.type] ?? "Charge";
	const parsed = parseISO(charge.entryDate);
	if (Number.isNaN(parsed.getTime())) return typeLabel;
	return charge.type === "rent"
		? `${typeLabel} ${format(parsed, "MMMM yyyy")}`
		: `${typeLabel} ${format(parsed, "MMM d, yyyy")}`;
}
