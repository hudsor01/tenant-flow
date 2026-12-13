"use client";

import { AlertTriangle, Download, Receipt } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import { Skeleton } from "#components/ui/skeleton";
import { expensePropertyName } from "#hooks/api/query-keys/expense-mappers";
import { useExpenses } from "#hooks/api/use-expense-mutations";
import { useExpenseSummary } from "#hooks/api/use-financials";
import { formatLocalYmd } from "#lib/formatters/date";
import { handleMutationError } from "#lib/mutation-error-handler";
import { CSV_MIME_TYPE } from "#lib/reports/csv";
import { downloadBlob } from "#lib/reports/download-blob";
import { expenseCategoryLabel } from "../../../../../supabase/functions/_shared/expense-categories";
import { ExpenseCategoryBreakdown } from "./_components/expense-category-breakdown";
import { ExpenseStats } from "./_components/expense-stats";
import { ExpenseTable } from "./_components/expense-table";
import { buildExpensesCsv } from "./expenses-csv";

/**
 * The Expense Report (66.4 S8, UI-19): every expense by category and
 * property, read-only. Expenses are added and edited on /expenses, which the
 * header links to.
 */
export default function ExpenseReportPage() {
	const [searchQuery, setSearchQuery] = useState("");
	const [currentPage, setCurrentPage] = useState(1);
	const itemsPerPage = 15;

	// Every expense, paged past PostgREST's 1000-row max, so the table, the
	// search and the CSV miss none. The stat cards are the year to date
	// (get_expense_summary) and say so.
	const { data: expenses, isLoading, error, refetch } = useExpenses();
	const { data: summary, isLoading: summaryLoading } = useExpenseSummary();

	const filteredExpenses = (() => {
		if (!expenses) return [];
		if (!searchQuery) return expenses;
		const query = searchQuery.toLowerCase();
		return expenses.filter(
			(expense) =>
				expense.description?.toLowerCase().includes(query) ||
				expense.vendor_name?.toLowerCase().includes(query) ||
				expensePropertyName(expense)?.toLowerCase().includes(query) ||
				expenseCategoryLabel(expense.category).toLowerCase().includes(query),
		);
	})();

	const totalPages = Math.ceil(filteredExpenses.length / itemsPerPage);
	const paginatedExpenses = filteredExpenses.slice(
		(currentPage - 1) * itemsPerPage,
		currentPage * itemsPerPage,
	);

	const handleSearchChange = (value: string) => {
		setSearchQuery(value);
		setCurrentPage(1);
	};

	const clearFilters = () => {
		setSearchQuery("");
		setCurrentPage(1);
	};

	const handleExportCsv = () => {
		if (filteredExpenses.length === 0) {
			toast.error("No data to download");
			return;
		}
		try {
			downloadBlob(
				new Blob([buildExpensesCsv(filteredExpenses)], {
					type: CSV_MIME_TYPE,
				}),
				`expenses-${formatLocalYmd(new Date())}.csv`,
			);
		} catch (exportError) {
			handleMutationError(
				exportError,
				"Export expenses CSV",
				"Couldn't export the expenses. Please try again.",
			);
		}
	};

	const totalExpenses = summary?.total_amount ?? 0;
	const monthlyAvg = summary?.monthly_average ?? 0;

	if (isLoading || summaryLoading) {
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
					<div>
						<Skeleton className="h-8 w-40 mb-2" />
						<Skeleton className="h-4 w-64" />
					</div>
					{/* Go to Expenses, then Export CSV. */}
					<div className="flex flex-wrap gap-2">
						<Skeleton className="h-10 w-40" />
						<Skeleton className="h-10 w-32" />
					</div>
				</div>
				{/* The stat row's columns and spans (ExpenseStats; 66.2-39 fix
				    round 4, Part 8c), so the loaded row does not reflow. */}
				<div className="@container/expense-stats mb-6">
					<div className="grid grid-cols-1 @min-[31rem]/expense-stats:grid-cols-2 @min-[47rem]/expense-stats:grid-cols-3 gap-4">
						{[1, 2, 3].map((i) => (
							<Skeleton
								key={i}
								className={`h-24 rounded-lg ${i === 3 ? "@min-[31rem]/expense-stats:col-span-2 @min-[47rem]/expense-stats:col-span-1" : ""}`}
							/>
						))}
					</div>
				</div>
				<Skeleton className="h-12 w-full mb-4 rounded-lg" />
				<div className="space-y-2">
					{[1, 2, 3, 4, 5].map((i) => (
						<Skeleton key={i} className="h-14 rounded-lg" />
					))}
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<div className="max-w-md mx-auto text-center py-16">
					<div className="w-16 h-16 rounded-lg bg-destructive/10 flex items-center justify-center mx-auto mb-6">
						<AlertTriangle className="w-8 h-8 text-destructive" />
					</div>
					<h2 className="text-xl font-semibold text-foreground mb-3">
						Failed to Load Expenses
					</h2>
					<p className="text-muted-foreground mb-6">An error occurred</p>
					<Button onClick={() => void refetch()} type="button">
						Try Again
					</Button>
				</div>
			</div>
		);
	}

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<BlurFade delay={0.1}>
				<div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
					<div>
						<h1 className="typography-h1">Expense Report</h1>
						<p className="mb-0 text-muted-foreground">
							Every expense you've recorded, by category and property.
						</p>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button variant="outline" asChild>
							<Link href="/expenses">
								<Receipt aria-hidden="true" className="w-4 h-4 mr-2" />
								Go to Expenses
							</Link>
						</Button>
						<Button variant="outline" onClick={handleExportCsv}>
							<Download aria-hidden="true" className="w-4 h-4 mr-2" />
							Export CSV
						</Button>
					</div>
				</div>
			</BlurFade>

			<ExpenseStats
				totalExpenses={totalExpenses}
				monthlyAvg={monthlyAvg}
				yearOverYear={summary?.yearOverYear ?? { status: "unavailable" }}
			/>

			{summary?.categories && (
				<ExpenseCategoryBreakdown categories={summary.categories} />
			)}

			<ExpenseTable
				expenses={expenses ?? []}
				filteredExpenses={filteredExpenses}
				paginatedExpenses={paginatedExpenses}
				searchQuery={searchQuery}
				currentPage={currentPage}
				totalPages={totalPages}
				itemsPerPage={itemsPerPage}
				onSearchChange={handleSearchChange}
				onPageChange={setCurrentPage}
				onClearFilters={clearFilters}
			/>
		</div>
	);
}
