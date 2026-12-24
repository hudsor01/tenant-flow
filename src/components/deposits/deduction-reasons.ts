import type { DepositEntry } from "#hooks/api/query-keys/deposit-keys";

export const DEDUCTION_REASON_LABELS: Record<
	NonNullable<DepositEntry["reason"]>,
	string
> = {
	unpaid_rent: "Rent or charges owed",
	cleaning: "Cleaning",
	damage: "Damage",
	other: "Other",
};
