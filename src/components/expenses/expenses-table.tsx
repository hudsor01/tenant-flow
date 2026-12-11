"use client";

/**
 * The /expenses list (66.4 EXP-01, UI-SPEC S1, UI-04): the virtualized flex
 * table the tenants and leases lists use. An owner's expenses grow without
 * bound (every repair, bill and recurring entry), so only the rows in view
 * are in the DOM; the page fetches at most 1000, latest date first, and says when
 * there are more.
 *
 * No sorting, selection or paging: the server's order (latest date first) is the
 * order, and the page's filters narrow it.
 */

import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { cn } from "#lib/utils";
import { EXPENSE_COLUMN_CLASS, ExpensesTableRow } from "./expenses-table-row";

const HEADER_CELL_CLASS = "px-4 py-3 text-sm font-medium text-foreground";

/** The header row's visible columns, in order, before Actions. */
const HEADER_COLUMNS = [
	{ label: "Date", className: EXPENSE_COLUMN_CLASS.date },
	{ label: "Expense", className: EXPENSE_COLUMN_CLASS.expense },
	{ label: "Property", className: EXPENSE_COLUMN_CLASS.property },
	{ label: "Category", className: EXPENSE_COLUMN_CLASS.category },
	{ label: "Amount", className: EXPENSE_COLUMN_CLASS.amount },
] as const;

interface ExpensesTableProps {
	expenses: ExpenseRow[];
	onEdit: (expense: ExpenseRow) => void;
	onDelete: (expense: ExpenseRow) => void;
}

export function ExpensesTable({
	expenses,
	onEdit,
	onDelete,
}: ExpensesTableProps) {
	const tableScrollRef = useRef<HTMLDivElement>(null);
	const rowVirtualizer = useVirtualizer({
		count: expenses.length,
		getScrollElement: () => tableScrollRef.current,
		estimateSize: () => 64,
		overscan: 5,
	});

	return (
		<div
			ref={tableScrollRef}
			className="overflow-auto max-h-[calc(100vh-400px)]"
		>
			{/* grid/flex strip the implicit table ARIA roles, so explicit role
			    attributes are restored on every structural element (the
			    tenants table precedent). */}
			<table
				className="grid w-full"
				role="table"
				aria-rowcount={expenses.length + 1}
			>
				<thead
					className="grid sticky top-0 z-10 bg-muted/50 border-b border-border"
					role="rowgroup"
				>
					<tr className="flex w-full" role="row" aria-rowindex={1}>
						{HEADER_COLUMNS.map((column) => (
							<th
								key={column.label}
								role="columnheader"
								className={cn(column.className, HEADER_CELL_CLASS)}
							>
								{column.label}
							</th>
						))}
						{/* A real cell holding visually hidden text, so the header row
						    names the actions column (ledger F39 precedent). */}
						<th
							role="columnheader"
							className={cn(EXPENSE_COLUMN_CLASS.actions, HEADER_CELL_CLASS)}
						>
							<span className="sr-only">Actions</span>
						</th>
					</tr>
				</thead>
				<tbody
					className="relative grid divide-y divide-border"
					role="rowgroup"
					style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
				>
					{rowVirtualizer.getVirtualItems().map((virtualRow) => {
						const expense = expenses[virtualRow.index]!;
						return (
							<ExpensesTableRow
								key={expense.id}
								expense={expense}
								virtualRow={virtualRow}
								onEdit={onEdit}
								onDelete={onDelete}
							/>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}
