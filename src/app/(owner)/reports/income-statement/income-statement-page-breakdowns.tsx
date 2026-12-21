import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { formatFixed } from "#lib/formatters/signed";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { costTextClass } from "#lib/utils/money-tone";
import type { IncomeStatementLine } from "./income-statement-view";

interface IncomeStatementPageBreakdownsProps {
	revenueItems: IncomeStatementLine[];
	expenseItems: IncomeStatementLine[];
	totalRevenue: number;
	totalExpenses: number;
}

export function IncomeStatementPageBreakdowns({
	revenueItems,
	expenseItems,
	totalRevenue,
	totalExpenses,
}: IncomeStatementPageBreakdownsProps) {
	return (
		<div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
			{/* Revenue Breakdown */}
			<BlurFade delay={0.3}>
				<div className="bg-card border border-border rounded-lg p-6">
					<h2 className="font-medium text-foreground mb-4 flex items-center gap-2 text-title-3 tracking-normal">
						<ArrowUpRight className="w-4 h-4 text-success-text" />
						Revenue Breakdown
					</h2>
					<div className="space-y-3">
						{revenueItems.map((item) => {
							return (
								<div
									key={item.label}
									className="flex items-center justify-between py-2 border-b border-border last:border-0"
								>
									<div className="flex items-center gap-3">
										<div className="w-2 h-2 rounded-full bg-success-text" />
										<span className="text-sm text-foreground">
											{item.label}
										</span>
									</div>
									<div className="flex items-center gap-4">
										<span className="text-sm text-muted-foreground">
											{formatFixed(item.share, 1)}%
										</span>
										<span className="text-sm font-medium text-foreground tabular-nums">
											{formatCurrency(item.amount)}
										</span>
									</div>
								</div>
							);
						})}
						<div className="flex items-center justify-between pt-3 border-t border-border">
							<span className="text-sm font-medium text-foreground">
								Total Revenue
							</span>
							<span className="text-sm font-semibold text-success-text tabular-nums">
								{formatCurrency(totalRevenue)}
							</span>
						</div>
					</div>
				</div>
			</BlurFade>

			{/* Expense Breakdown */}
			<BlurFade delay={0.35}>
				<div className="bg-card border border-border rounded-lg p-6">
					<h2 className="font-medium text-foreground mb-4 flex items-center gap-2 text-title-3 tracking-normal">
						<ArrowDownRight className="w-4 h-4 text-destructive-text" />
						Expense Breakdown
					</h2>
					<div className="space-y-3">
						{expenseItems.map((item) => {
							return (
								<div
									key={item.label}
									className="flex items-center justify-between py-2 border-b border-border last:border-0"
								>
									<div className="flex items-center gap-3">
										<div className="w-2 h-2 rounded-full bg-destructive-text" />
										<span className="text-sm text-foreground">
											{item.label}
										</span>
									</div>
									<div className="flex items-center gap-4">
										<span className="text-sm text-muted-foreground">
											{formatFixed(item.share, 1)}%
										</span>
										<span className="text-sm font-medium text-foreground tabular-nums">
											{formatCurrency(item.amount)}
										</span>
									</div>
								</div>
							);
						})}
						<div className="flex items-center justify-between pt-3 border-t border-border">
							<span className="text-sm font-medium text-foreground">
								Total Expenses
							</span>
							<span
								className={cn(
									"text-sm font-semibold tabular-nums",
									costTextClass(totalExpenses),
								)}
							>
								{formatCurrency(totalExpenses)}
							</span>
						</div>
					</div>
				</div>
			</BlurFade>
		</div>
	);
}
