import { DollarSign, ReceiptText, Scale, TriangleAlert } from "lucide-react";
import { MetricCard } from "#components/ledger/ledger-metric-card";
import type { RentRoll } from "#hooks/api/query-keys/rent-roll-keys";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import { rentRollMonthLabel } from "./rent-roll-month";

export const RENT_ROLL_STRIP_GRID =
	"grid grid-cols-1 gap-4 @min-[22.5rem]/rent-roll-totals:grid-cols-2 @min-[45.5rem]/rent-roll-totals:grid-cols-4";

/**
 * A strip figure. The strip shows only with a tracked lease, where SQL always
 * sends a figure (the mapper rejects a null there); a null still reads as text,
 * never as $0.00 (ROLL-04).
 */
function stripFigure(value: number | null): string {
	return value === null ? "Not tracked" : formatCurrency(value);
}

/** The strip's note: the as-of day, and the untracked leases it leaves out. */
function stripNote(roll: RentRoll): string {
	const base = `Balances as of ${formatDate(roll.today)}. Totals cover tracked leases only.`;
	const untracked = roll.totals.untrackedLeases;
	if (untracked === 0) return base;
	return `${base} ${formatCount(untracked, "lease")} not tracked ${untracked === 1 ? "is" : "are"} left out.`;
}

/** The month's totals over the roll: the page's strip, and the sample's. */
export function RentRollTotalsStrip({ roll }: { roll: RentRoll }) {
	return (
		<div className="@container/rent-roll-totals">
			<div className={RENT_ROLL_STRIP_GRID}>
				<MetricCard
					icon={DollarSign}
					label={`Charged in ${rentRollMonthLabel(roll.month.slice(0, 7))}`}
					value={stripFigure(roll.totals.charged)}
				/>
				<MetricCard
					icon={ReceiptText}
					label="Received"
					value={stripFigure(roll.totals.received)}
				/>
				<MetricCard
					icon={Scale}
					label="Total owed"
					value={stripFigure(roll.totals.totalOwed)}
				/>
				<MetricCard
					icon={TriangleAlert}
					label="Late"
					value={formatCount(roll.totals.lateLeases, "lease")}
					{...(roll.totals.lateLeases > 0
						? { valueClassName: "text-destructive-text" }
						: {})}
				/>
			</div>
			<p className="mb-0 mt-3 text-xs text-muted-foreground">
				{stripNote(roll)}
			</p>
		</div>
	);
}
