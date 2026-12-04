import { Receipt } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { formatCurrency } from "#lib/utils/currency";
import type { ExpenseCategorySummary } from "#types/analytics";

interface ExpenseCategoryBreakdownProps {
	categories: ExpenseCategorySummary[];
}

/**
 * The year to date's expenses by category (66.4 S8). Each chip prints the
 * category's label from the shared list (expenseCategoryLabel, applied by
 * financialQueries.expenseSummary), as given: no case transform and one style
 * for every category.
 */
export function ExpenseCategoryBreakdown({
	categories,
}: ExpenseCategoryBreakdownProps) {
	if (categories.length === 0) return null;

	return (
		<BlurFade delay={0.35}>
			<div className="bg-card border border-border rounded-lg p-4 mb-6">
				<h2 className="text-sm font-medium text-foreground mb-3 tracking-normal">
					Expenses by Category, Year to Date
				</h2>
				<div className="flex flex-wrap gap-4">
					{categories.map((category) => (
						<div key={category.category} className="flex items-center gap-3">
							<span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-muted text-muted-foreground">
								<Receipt aria-hidden="true" className="w-3 h-3" />
								{category.category}
							</span>
							<span className="text-sm text-muted-foreground">
								{formatCurrency(category.amount)} (
								{category.percentage.toFixed(1)}%)
							</span>
						</div>
					))}
				</div>
			</div>
		</BlurFade>
	);
}
