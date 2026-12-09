"use client";

/**
 * A property's Expenses card (66.4 EXP-01, UI-SPEC S5, UI-16): the 5 most
 * recent expenses on the property, Add expense with the property locked, and
 * View all expenses, which opens /expenses filtered to this property.
 *
 * The list reads the server-filtered expense factory, so the 5 rows are the
 * newest of every expense on the property (repairs, recurring entries and
 * one-off costs alike), whatever the owner has recorded elsewhere. The expense
 * write's fan-out refreshes it after a save.
 */

import { useQuery } from "@tanstack/react-query";
import { Plus, Receipt } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ExpenseDialog } from "#components/expenses/expense-dialog";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
} from "#components/ui/card";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import {
	type ExpenseRow,
	expenseQueries,
} from "#hooks/api/query-keys/expense-keys";
import { expenseName } from "#hooks/api/query-keys/expense-mappers";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import type { Property } from "#types/core";
import { expenseCategoryLabel } from "../../../supabase/functions/_shared/expense-categories";

/** How many of the property's newest expenses the card lists (UI-16). */
const RECENT_EXPENSES_LIMIT = 5;

interface PropertyExpensesCardProps {
	propertyId: string;
	propertyName: string;
	/**
	 * The property's status. A soft-deleted property's page is reachable by
	 * its URL: its expenses still list here, and Add expense records a
	 * single cost on it (no Repeat).
	 */
	propertyStatus: Property["status"];
}

/** Line 2 of a row: the date, the category and, when recorded, the payee. */
function rowDetails(expense: ExpenseRow): string {
	const base = `${formatDate(expense.expense_date)} · ${expenseCategoryLabel(expense.category)}`;
	return expense.vendor_name ? `${base} · ${expense.vendor_name}` : base;
}

export function PropertyExpensesCard({
	propertyId,
	propertyName,
	propertyStatus,
}: PropertyExpensesCardProps) {
	const [dialogOpen, setDialogOpen] = useState(false);
	const expensesQuery = useQuery(
		expenseQueries.filtered({
			propertyId,
			limit: RECENT_EXPENSES_LIMIT,
			offset: 0,
			// The card lists the 5 newest and never prints a total.
			withTotal: false,
		}),
	);
	// The query is keyed by property id and the app keeps previous data
	// (keepPreviousData): until this property's rows land, the data is the
	// last property's, so the card shows the skeleton, never those rows.
	const pending = expensesQuery.isLoading || expensesQuery.isPlaceholderData;
	const expenses = pending ? [] : (expensesQuery.data?.rows ?? []);

	return (
		<Card>
			{/* The header primitive is a grid, so it is made a flex row that wraps:
			    at 320px the two actions drop under the title instead of
			    squeezing it. */}
			<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
				<div className="grid min-w-0 gap-1.5">
					{/* A real heading (CardTitle renders a div), sized as CardTitle. */}
					<h2 data-slot="card-title" className="text-base leading-none">
						Expenses
					</h2>
					<CardDescription>
						The 5 most recent expenses on this property.
					</CardDescription>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" size="sm" asChild>
						<Link href={`/expenses?property=${propertyId}`}>
							View all expenses
						</Link>
					</Button>
					<Button
						variant="outline"
						size="sm"
						className="gap-1.5"
						onClick={() => setDialogOpen(true)}
					>
						<Plus aria-hidden="true" className="size-4" />
						Add expense
					</Button>
				</div>
			</CardHeader>
			<CardContent>
				{pending ? (
					<div className="space-y-2">
						{[0, 1, 2].map((row) => (
							<Skeleton key={row} className="h-12 w-full" />
						))}
					</div>
				) : expensesQuery.isError && expensesQuery.data === undefined ? (
					<div className="flex flex-wrap items-center gap-3">
						{/* Never a raw PostgREST string: handlePostgrestError logged it. */}
						<p className="mb-0 text-sm text-muted-foreground">
							Couldn't load expenses.
						</p>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => {
								void expensesQuery.refetch();
							}}
						>
							Try again
						</Button>
					</div>
				) : expenses.length === 0 ? (
					<Empty className="p-6 md:p-6">
						<EmptyMedia variant="icon">
							<Receipt aria-hidden="true" />
						</EmptyMedia>
						<EmptyHeader>
							<EmptyDescription className="mb-0">
								No expenses recorded for this property yet.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<ul className="divide-y divide-border pl-0 my-0 [&>li]:mb-0">
						{expenses.map((expense) => (
							<li
								key={expense.id}
								className="flex items-start justify-between gap-3 py-3"
							>
								<div className="min-w-0">
									<p className="mb-0 truncate text-sm font-medium">
										{expenseName(expense)}
									</p>
									<p className="mb-0 truncate text-xs text-muted-foreground">
										{rowDetails(expense)}
									</p>
								</div>
								<p className="mb-0 shrink-0 text-sm font-medium tabular-nums">
									{formatCurrency(expense.amount)}
								</p>
							</li>
						))}
					</ul>
				)}
			</CardContent>
			<ExpenseDialog
				mode="property"
				propertyId={propertyId}
				propertyName={propertyName}
				propertyStatus={propertyStatus}
				open={dialogOpen}
				onOpenChange={setDialogOpen}
			/>
		</Card>
	);
}
