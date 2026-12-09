"use client";

import { DollarSign, Plus } from "lucide-react";
import { useState } from "react";
import { ExpenseDialog } from "#components/expenses/expense-dialog";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import type { ExpenseCardRow } from "#hooks/api/query-keys/expense-keys";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import { expenseCategoryLabel } from "../../../../supabase/functions/_shared/expense-categories";

interface ExpensesCardProps {
	maintenanceId: string;
	/**
	 * The request's property (its unit's), which a new expense is recorded
	 * on; null when the unit row is not visible, and then nothing can be added.
	 */
	propertyId: string | null;
	/** The request's unit, which a new expense is recorded on. */
	unitId: string;
	propertyName: string | null;
	unitNumber: string | null;
	/** The request's assigned vendor, which prefills a new expense's payee. */
	vendorName: string | null;
	/** The request's expenses; undefined until they load. */
	expenses: ExpenseCardRow[] | undefined;
	/** The load failed with none loaded: say so, with Try again. */
	loadFailed: boolean;
	onRetry: () => void;
}

export function ExpensesCard({
	maintenanceId,
	propertyId,
	unitId,
	propertyName,
	unitNumber,
	vendorName,
	expenses,
	loadFailed,
	onRetry,
}: ExpensesCardProps) {
	const [dialogOpen, setDialogOpen] = useState(false);
	const totalExpenses = (expenses ?? []).reduce(
		(sum, e) => sum + (e.amount ?? 0),
		0,
	);

	return (
		<Card>
			{/* The header primitive is a grid, so `flex-row justify-between`
			    alone did nothing and Add expense sat under the title; it is a
			    flex row that wraps (66.2-39 fix round 4, Part 8e). mb-0 below
			    on each paragraph that ends a block or is a flex item: the base
			    margin added 16px inside the row or under the empty state. */}
			<CardHeader className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<CardTitle className="text-base">Expenses</CardTitle>
					<CardDescription>
						Track costs associated with this request
					</CardDescription>
				</div>
				{/* The shared expense dialog (66.4 D-23, UI-17), with property and
				    unit locked from the request; the expense write's fan-out
				    refreshes this card. */}
				{propertyId === null ? null : (
					<>
						<Button
							variant="outline"
							size="sm"
							className="gap-1.5"
							onClick={() => setDialogOpen(true)}
						>
							<Plus aria-hidden="true" className="size-4" />
							Add expense
						</Button>
						<ExpenseDialog
							mode="maintenance"
							maintenanceRequestId={maintenanceId}
							propertyId={propertyId}
							unitId={unitId}
							propertyName={propertyName}
							unitNumber={unitNumber}
							vendorName={vendorName}
							open={dialogOpen}
							onOpenChange={setDialogOpen}
						/>
					</>
				)}
			</CardHeader>
			<CardContent>
				{expenses === undefined ? (
					loadFailed ? (
						<div className="flex flex-wrap items-center gap-3">
							{/* Never a raw PostgREST string: handlePostgrestError logged it. */}
							<p className="mb-0 text-sm text-muted-foreground">
								Couldn't load expenses.
							</p>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={onRetry}
							>
								Try again
							</Button>
						</div>
					) : (
						<div className="space-y-3">
							{[0, 1, 2].map((row) => (
								<Skeleton key={row} className="h-14 w-full" />
							))}
						</div>
					)
				) : expenses.length === 0 ? (
					<Empty className="p-6 md:p-6">
						<EmptyMedia variant="icon">
							<DollarSign aria-hidden="true" />
						</EmptyMedia>
						<EmptyHeader>
							<EmptyDescription className="mb-0">
								No expenses recorded yet
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<div className="space-y-3">
						{expenses.map((expense) => (
							<div
								key={expense.id}
								className="flex items-center justify-between p-3 rounded-lg border bg-muted/20"
							>
								{/* S6: payee, then category and date, then the description.
								    Tight lines (mb-0): the base p margin would split one row. */}
								<div>
									<p className="mb-0 font-medium">
										{expense.vendor_name || "No payee recorded"}
									</p>
									<p className="mb-0 text-xs text-muted-foreground">
										{`${expenseCategoryLabel(expense.category)} · ${formatDate(expense.expense_date)}`}
									</p>
									{expense.description ? (
										<p className="mb-0 mt-1 text-sm text-muted-foreground">
											{expense.description}
										</p>
									) : null}
								</div>
								<p className="mb-0 shrink-0 font-medium">
									{formatCurrency(expense.amount ?? 0)}
								</p>
							</div>
						))}
						<div className="flex items-center justify-between pt-3 border-t">
							<p className="mb-0 font-medium">Total</p>
							<p className="mb-0 font-bold text-lg">
								{formatCurrency(totalExpenses)}
							</p>
						</div>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
