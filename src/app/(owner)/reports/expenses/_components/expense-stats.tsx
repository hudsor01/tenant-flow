import { Calendar, Minus, TrendingDown, TrendingUp } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { BorderBeam } from "#components/ui/border-beam";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import { formatDateWindow } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import type { ExpenseYearOverYear } from "#types/analytics";

// There is no "Maintenance" tile: get_expense_summary's categories are vendor
// names, and every expense is on a maintenance request
// (expenses.maintenance_request_id is NOT NULL), so all of it is maintenance
// spend and the tile could only restate Total Expenses (it read the category
// named exactly "maintenance": a vendor of that name's spend, else $0).
interface ExpenseStatsProps {
	totalExpenses: number;
	monthlyAvg: number;
	yearOverYear: ExpenseYearOverYear;
}

/** The U+2212 typographic minus the other trend figures use. */
const MINUS = String.fromCharCode(0x2212);

/**
 * The year to date against the same dates a year earlier (get_expense_summary,
 * 20261110123120). Spending more is the destructive direction. With no prior
 * period from the server (the body before) the change is unavailable; with
 * nothing spent then there is no prior figure to compare with.
 */
function YearOverYearTile({
	yearOverYear,
}: {
	yearOverYear: ExpenseYearOverYear;
}) {
	if (yearOverYear.status === "unavailable" || yearOverYear.change === null) {
		return (
			<Stat className="relative h-full content-start overflow-hidden">
				<StatLabel>YoY Change</StatLabel>
				<StatValue className="flex items-baseline text-base font-semibold text-muted-foreground">
					{yearOverYear.status === "unavailable"
						? "Unavailable"
						: "No prior figure"}
				</StatValue>
				<StatIndicator variant="icon" color="primary">
					<Minus />
				</StatIndicator>
				<StatDescription>
					{yearOverYear.status === "unavailable"
						? "Year-over-year pending"
						: `Nothing spent ${formatDateWindow(yearOverYear.priorPeriod)}`}
				</StatDescription>
			</Stat>
		);
	}
	// Rounded on its size, so a fall of 0.05% prints like a rise of 0.05%
	// (Math.round sends -0.5 to -0).
	const rounded =
		(Math.sign(yearOverYear.change) *
			Math.round(Math.abs(yearOverYear.change) * 10)) /
		10;
	// FIX-03: a change that rounds to 0.0 is a word, never 0.0%.
	if (rounded === 0) {
		return (
			<Stat className="relative h-full content-start overflow-hidden">
				<StatLabel>YoY Change</StatLabel>
				<StatValue className="flex items-baseline text-base font-semibold">
					Unchanged
				</StatValue>
				<StatIndicator variant="icon" color="primary">
					<Minus />
				</StatIndicator>
				<StatDescription>
					vs {formatDateWindow(yearOverYear.priorPeriod)}
				</StatDescription>
			</Stat>
		);
	}
	const rose = rounded > 0;
	return (
		<Stat className="relative h-full content-start overflow-hidden">
			<StatLabel>YoY Change</StatLabel>
			<StatValue
				className={`flex items-baseline ${rose ? "text-destructive-text" : "text-success-text"}`}
			>
				{rose ? "+" : MINUS}
				{Math.abs(rounded).toFixed(1)}%
			</StatValue>
			<StatIndicator variant="icon" color={rose ? "destructive" : "success"}>
				{rose ? <TrendingUp /> : <TrendingDown />}
			</StatIndicator>
			<StatDescription>
				vs {formatDateWindow(yearOverYear.priorPeriod)}
			</StatDescription>
		</Stat>
	);
}

export function ExpenseStats({
	totalExpenses,
	monthlyAvg,
	yearOverYear,
}: ExpenseStatsProps) {
	// The columns step on the row's own width, never the viewport's (66.2-39
	// fix round 4, Part 8c): one until two tiles hold $1,234,567.00, then the
	// year over year tile under the first two, all three in a row from where
	// three do. Two columns at 320 gave each tile 78px, and owner A's $0.00
	// (80.36px) ran past it.
	return (
		<div className="@container/expense-stats mb-6">
			<div className="grid grid-cols-1 @min-[31rem]/expense-stats:grid-cols-2 @min-[47rem]/expense-stats:grid-cols-3 gap-4">
				<BlurFade delay={0.15} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						{totalExpenses > 0 && (
							<BorderBeam
								size={80}
								duration={10}
								colorFrom="var(--color-destructive)"
								colorTo="oklch(from var(--color-destructive) l c h / 0.3)"
							/>
						)}
						<StatLabel>Total Expenses</StatLabel>
						<StatValue className="flex items-baseline text-destructive-text">
							{formatCurrency(totalExpenses)}
						</StatValue>
						<StatIndicator variant="icon" color="destructive">
							<TrendingDown />
						</StatIndicator>
						<StatDescription>year to date</StatDescription>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.2} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<StatLabel>Monthly Average</StatLabel>
						<StatValue className="flex items-baseline">
							{formatCurrency(monthlyAvg)}
						</StatValue>
						<StatIndicator variant="icon" color="primary">
							<Calendar />
						</StatIndicator>
						{/* monthly_average: the trailing 12 months, this month included,
					    zero-filled (get_expense_summary), not the year to date. */}
						<StatDescription>per month, last 12 months</StatDescription>
					</Stat>
				</BlurFade>

				{/* Its window ("vs Jan 1 to Nov 2, 2025") gets a row to itself
				    in two columns, beside no half-width neighbour. */}
				<BlurFade
					delay={0.25}
					className="h-full @min-[31rem]/expense-stats:col-span-2 @min-[47rem]/expense-stats:col-span-1"
				>
					<YearOverYearTile yearOverYear={yearOverYear} />
				</BlurFade>
			</div>
		</div>
	);
}
