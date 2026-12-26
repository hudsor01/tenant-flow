import type { BankReviewRow } from "#lib/bank-import/review-row";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";

/** A bank row and its buttons, side by side once there is room. */
export const BANK_ROW =
	"flex flex-col items-start gap-3 py-4 lg:flex-row lg:items-center lg:justify-between";

/** Names a row in its buttons' labels. */
export const bankRowName = ({ amount, description, postedOn }: BankReviewRow) =>
	`${formatCurrency(amount)}, ${description || formatDate(postedOn)}`;

export function BankRowLine({
	row,
	note,
}: {
	row: BankReviewRow;
	note: string;
}) {
	return (
		<div className="min-w-0">
			<p className="mb-0 font-medium wrap-anywhere">
				<span className="tabular-nums">{formatCurrency(row.amount)}</span>
				{` · ${row.description || "No description"}`}
			</p>
			<p className="mb-0 text-sm text-muted-foreground wrap-anywhere">
				{`${formatDate(row.postedOn)} · ${row.account}`}
			</p>
			<p className="mb-0 mt-1 text-sm wrap-anywhere">{note}</p>
		</div>
	);
}
