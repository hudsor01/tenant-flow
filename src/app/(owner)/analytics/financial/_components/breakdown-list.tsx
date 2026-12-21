import Link from "next/link";
import { formatCurrency } from "#lib/utils/currency";
import type { FinancialBreakdownRow } from "#types/analytics";

interface BreakdownListProps {
	title: string;
	rows: FinancialBreakdownRow[];
	/**
	 * Optional drill-down destination. The "View details" link renders only when
	 * a real route is supplied — no dead `href="#"` affordance.
	 */
	detailsHref?: string;
}

/** How many rows the list names before it sums the rest. */
const NAMED_ROWS = 5;

/**
 * The roll-up row's label. Not "Other": that is an expense category of its
 * own, which can stand in the list beside this row.
 */
const REST_ROW_LABEL = "All other categories";

/**
 * The rows the list shows (fix list P1-6): the first five as given, then one
 * row summing every row after them, so the list adds up to the total. Five
 * rows or fewer are shown as they are, with no roll-up.
 */
function breakdownRows(rows: FinancialBreakdownRow[]): FinancialBreakdownRow[] {
	if (rows.length <= NAMED_ROWS) return rows;
	return [
		...rows.slice(0, NAMED_ROWS),
		{
			label: REST_ROW_LABEL,
			value: rows.slice(NAMED_ROWS).reduce((sum, row) => sum + row.value, 0),
		},
	];
}

export function BreakdownList({
	title,
	rows,
	detailsHref,
}: BreakdownListProps) {
	return (
		<div className="space-y-4">
			<div className="flex items-center justify-between">
				<p className="mb-0 text-muted-foreground font-medium">{title}</p>
				{detailsHref ? (
					<Link
						className="text-sm text-muted-foreground underline-offset-2 hover:underline"
						href={detailsHref}
					>
						View details
					</Link>
				) : null}
			</div>
			<div className="space-y-3">
				{breakdownRows(rows).map((item) => (
					<div
						key={`${title}-${item.label}`}
						className="flex items-center justify-between"
					>
						<span className="text-sm">{item.label}</span>
						<div className="text-muted-foreground">
							{formatCurrency(item.value)}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
