"use client";

import { useQuery } from "@tanstack/react-query";
import {
	type ExpenseRow,
	type ExpenseSplitPartRow,
	expenseQueries,
} from "#hooks/api/query-keys/expense-keys";
import { expensePropertyName } from "#hooks/api/query-keys/expense-mappers";
import { joinPresent } from "#lib/formatters/text";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { formatCurrency } from "#lib/utils/currency";

/** "$120.00 on Maple Court, Unit 4B". */
function partText(part: ExpenseSplitPartRow): string {
	const place = joinPresent(
		[expensePropertyName(part), formatUnitLabel(part.unit_number)],
		", ",
	);
	const amount = formatCurrency(part.amount);
	return place ? `${amount} on ${place}` : amount;
}

/**
 * Where the rest of a split receipt went, over one part's form: an edit here
 * changes this part alone, so the receipt's total moves with it.
 */
export function SplitPartNote({
	expense,
	splitId,
}: {
	expense: ExpenseRow;
	splitId: string;
}) {
	const { data } = useQuery(expenseQueries.split(splitId));
	const parts = data?.filter((part) => part.status !== "inactive");
	const others = parts?.filter((part) => part.id !== expense.id);
	const total = parts?.reduce((sum, part) => sum + part.amount, 0) ?? 0;
	return (
		<p className="text-sm text-muted-foreground">
			This is one part of a split receipt. Changes apply to this part only.
			{others !== undefined && others.length > 0
				? ` The rest is ${others.map(partText).join("; ")}. Together: ${formatCurrency(total)}.`
				: null}
			{others?.length === 0 ? " The other parts were deleted." : null}
		</p>
	);
}
