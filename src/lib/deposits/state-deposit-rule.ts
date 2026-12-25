/**
 * The deposit return rule for a property's state (66.6 DEP-03): the reference
 * card's row, and the due date where the statute gives a plain count
 * (66.6-CONTEXT D-11). Deposit law follows the property, not the lease's
 * governing-law choice (D-12).
 */
import { addDays } from "date-fns";
import {
	type StateDeposit,
	stateData,
} from "#app/resources/security-deposit-reference-card/deposit-data";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";

/** The rule for a two-letter state code; null when it is not one we hold. */
export function stateDepositRule(code: string | null): StateDeposit | null {
	const abbr = code?.trim().toUpperCase();
	return stateData.find((row) => row.abbr === abbr) ?? null;
}

/**
 * The last day counted from move-out, move-out itself being day zero. Null
 * without a move-out day, or where the count can start on another day.
 */
export function depositDueDate(
	rule: StateDeposit,
	movedOutOn: string | null,
): string | null {
	const day = movedOutOn ? parseLocalYmd(movedOutOn) : undefined;
	if (!day || rule.daysFromMoveOut === undefined) return null;
	return formatLocalYmd(addDays(day, rule.daysFromMoveOut));
}
