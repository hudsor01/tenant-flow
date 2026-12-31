/**
 * Pure ledger-derivation math for the interactive rent-ledger table
 * (LEDGER-02/03/05). Dollars end-to-end — no cents, no hundredfold scaling
 * (D-00, the v8.0 100x bug class).
 *
 * Scope (W3): the DATABASE is the single source of truth for the aggregate
 * ledger summary and the late count — `get_lease_ledger_summary` (55-02). This
 * module deliberately mirrors that derivation on the client for one reason: the
 * ledger table is interactive (per-row running balance, sorting, filtering) and
 * cannot round-trip the DB per row without breaking that interactivity. The
 * duplication is accepted, explicit, and drift-guarded by unit assertions.
 */

/**
 * When an unpaid charge counts as late: the DATABASE decides. A charge is late
 * once the owner's day is past its `due_date` plus the lease's Grace Period
 * (`grace_period_days`); `get_lease_ledger` returns that date per charge as
 * `late_after`, and `get_lease_ledger_summary` counts late charges by the same
 * rule, through `rent_charge_is_late`. The table only compares `late_after`
 * with today, so there is no grace constant here to drift.
 */

/**
 * numeric(10,2) tolerance: ledger amounts carry two decimal places, so anything
 * smaller than half a cent is float dust, not a real balance. Used instead of
 * rounding so this module contains no money-scale arithmetic at all.
 */
export const CENT_TOLERANCE = 0.005;

/** One entry in a lease's chronological ledger stream (charge or receipt). */
export type LedgerEntry = {
	id: string;
	kind: "charge" | "receipt";
	/** 'rent' | 'late_fee' | 'manual_charge' | 'credit' | 'opening' for charges. */
	type: string;
	/** Signed DOLLARS. Credits and reversals are negative. */
	amount: number;
	/** YYYY-MM-DD. */
	entryDate: string;
	/** YYYY-MM-DD; charges only. */
	dueDate: string | null;
	/**
	 * YYYY-MM-DD; charges only: the due date plus the lease's grace period.
	 * An unpaid charge is late from the day after.
	 */
	lateAfter: string | null;
	/** Set when this entry negates another entry (append-only correction). */
	reversesId: string | null;
	/** Charges only: the charge this receipt is allocated against. */
	chargeId: string | null;
	/** Charges only: sum of receipts allocated to this charge, in DOLLARS. */
	receiptsSum: number;
};

/** Derived per-charge state rendered as a badge. Never stored. */
export type ChargeState = "paid" | "partial" | "unpaid" | "late";

/**
 * A ledger entry with its cumulative balance at that point in the stream.
 *
 * Generic over the entry so a richer row (the mapper's `LedgerEntryRow`, which
 * adds `description` / `method`) keeps its extra columns through the
 * derivation instead of being narrowed back to the base contract.
 */
export type LedgerEntryWithBalance<T extends LedgerEntry = LedgerEntry> = T & {
	runningBalance: number;
};

/**
 * The ids of every voided entry: each entry that reverses another, and each
 * entry another reverses (D-06). A voided pair keeps its place on the ledger
 * and nets to zero, so nothing reads either half as owed. The same rule as
 * get_rent_roll's `voided` column.
 */
export function voidedEntryIds(entries: readonly LedgerEntry[]): Set<string> {
	const voided = new Set<string>();
	for (const entry of entries) {
		if (entry.reversesId === null) continue;
		voided.add(entry.id);
		voided.add(entry.reversesId);
	}
	return voided;
}

/**
 * The order the ledger reads in: the opening line first, then by date.
 * `get_lease_ledger` puts every opening line first, so one that "Start
 * earlier" replaced stood above lines dated before it. A voided one takes its
 * own date's place. The sort is stable: a day's lines keep the RPC's order.
 */
export function inLedgerOrder<T extends LedgerEntry>(
	entries: readonly T[],
): T[] {
	const voided = voidedEntryIds(entries);
	const rank = (entry: T) =>
		entry.type === "opening" && !voided.has(entry.id) ? 0 : 1;
	return [...entries].sort(
		(a, b) => rank(a) - rank(b) || a.entryDate.localeCompare(b.entryDate),
	);
}

/** The charges money can still be applied to: not voided, something owed. */
export function openCharges<T extends LedgerEntry>(entries: readonly T[]): T[] {
	const voided = voidedEntryIds(entries);
	return entries.filter(
		(entry) =>
			entry.kind === "charge" &&
			!voided.has(entry.id) &&
			entry.amount - entry.receiptsSum > CENT_TOLERANCE,
	);
}

/**
 * Round a dollar figure to the numeric(10,2) scale the database stores, so
 * accumulated float error never surfaces in the running balance.
 */
export function toLedgerScale(value: number): number {
	return Number(value.toFixed(2));
}

/**
 * Parse a YYYY-MM-DD ledger date as UTC midnight. Returns NaN for anything
 * unparseable so callers can degrade instead of throwing.
 */
function parseLedgerDate(date: string): number {
	return Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
}

/**
 * Is this charge past its grace window with money still owed?
 *
 * Applies the rule `get_lease_ledger_summary(p_today)` applies through
 * `rent_charge_is_late`: money still owed, and the owner's day past
 * `due_date` plus `grace_period_days`. `lateAfter` is that date from the
 * database (`get_lease_ledger`): that day is NOT late, the following day IS.
 * `today` is compared on its LOCAL calendar day (the owner's day, the same
 * one the summary receives as `p_today`), not the database's UTC
 * `current_date`, so the row badges and the summary's late count agree in
 * the evening. The local day is encoded at UTC midnight to compare with
 * `parseLedgerDate`. A charge with no `lateAfter` (a receipt, or a charge
 * with no due date) is never late.
 */
export function isLate(
	remaining: number,
	lateAfter: string | null,
	today: Date,
): boolean {
	if (lateAfter === null) return false;
	if (remaining <= CENT_TOLERANCE) return false;

	const lateAfterMs = parseLedgerDate(lateAfter);
	if (Number.isNaN(lateAfterMs)) return false;

	const todayMs = Date.UTC(
		today.getFullYear(),
		today.getMonth(),
		today.getDate(),
	);

	return todayMs > lateAfterMs;
}

/**
 * Derive a charge's paid/partial/unpaid/late state from the receipts allocated
 * against it. Precedence is paid -> late -> partial -> unpaid: a charge with a
 * remaining balance past the grace window reads as late even when it was
 * partially paid, matching the SQL late derivation (55-02).
 */
export function deriveChargeState(
	chargeAmount: number,
	receiptsSum: number,
	lateAfter: string | null,
	today: Date,
): ChargeState {
	const remaining = chargeAmount - receiptsSum;

	if (remaining <= CENT_TOLERANCE) return "paid";
	if (isLate(remaining, lateAfter, today)) return "late";
	if (receiptsSum > CENT_TOLERANCE) return "partial";
	return "unpaid";
}

/**
 * Attach a cumulative running balance to an already-ordered entry stream.
 *
 * Balance is the signed dollar total `Σ(charges) − Σ(receipts)` at each row:
 * charges add their signed amount (so a negative credit line reduces the
 * balance), receipts subtract theirs. Reversal rows carry the negated amount of
 * the entry they cancel, so a reversed pair nets back to zero (D-06).
 *
 * Generic over the entry type so the caller's row shape survives: the ledger
 * table feeds this `LedgerEntryRow[]` and still reads `description` / `method`
 * off the result, with no type assertion at the call site.
 */
export function computeRunningBalance<T extends LedgerEntry>(
	orderedEntries: readonly T[],
): LedgerEntryWithBalance<T>[] {
	let balance = 0;

	return orderedEntries.map((entry) => {
		balance = toLedgerScale(
			entry.kind === "charge" ? balance + entry.amount : balance - entry.amount,
		);
		return { ...entry, runningBalance: balance };
	});
}
