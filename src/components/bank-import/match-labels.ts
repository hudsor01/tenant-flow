import { chargePeriodLabel } from "#components/ledger/charge-period-label";
import type { MatchLease, OpenCharge } from "#lib/bank-import/suggest-deposit";
import { formatUnitLabel } from "#lib/formatters/unit-label";

/** "Jamie Example, Oak Street Unit 2": who a payment is from, and where. */
export function leaseLabel(lease: MatchLease | undefined): string {
	if (!lease) return "A deleted lease";
	const place = [lease.property, formatUnitLabel(lease.unit)]
		.filter(Boolean)
		.join(" ");
	return [...lease.tenants, place].join(", ");
}

/** "Rent December 2026". */
export const chargeLabel = ({ type, dueDate }: OpenCharge) =>
	chargePeriodLabel({ type, entryDate: dueDate });
