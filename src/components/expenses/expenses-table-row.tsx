"use client";

import type { VirtualItem } from "@tanstack/react-virtual";
import { MoreHorizontal, Pencil, Repeat, Trash2, Wrench } from "lucide-react";
import Link from "next/link";
import {
	getVirtualRowStyle,
	VIRTUAL_ROW_CLASS,
} from "#components/shared/virtualized-table-row";
import { Badge } from "#components/ui/badge";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { IconButton } from "#components/ui/icon-button";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { expensePropertyName } from "#hooks/api/query-keys/expense-mappers";
import { formatDate } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { expenseCategoryLabel } from "../../../supabase/functions/_shared/expense-categories";

/**
 * The /expenses table's columns (UI-SPEC S1), each class applied to its
 * header and its cells so they line up: Date from sm, Category from md,
 * Property from lg. Expense takes the room left over and truncates.
 */
export const EXPENSE_COLUMN_CLASS = {
	date: "hidden sm:flex w-28 shrink-0 items-center",
	expense: "flex flex-1 min-w-0 items-center",
	property: "hidden lg:flex flex-1 min-w-0 items-center",
	category: "hidden md:flex w-44 shrink-0 items-center",
	amount: "flex w-24 sm:w-28 shrink-0 items-center justify-end",
	actions: "flex w-14 shrink-0 items-center justify-end",
} as const;

/** The row's visible name: its description, or its category's label. */
export function expenseName(expense: ExpenseRow): string {
	return expense.description || expenseCategoryLabel(expense.category);
}

/** Line 2 joins what is recorded, skipping what is not. */
function joinParts(parts: ReadonlyArray<string | null | undefined>): string {
	return parts.filter((part): part is string => Boolean(part)).join(" · ");
}

interface ExpensesTableRowProps {
	expense: ExpenseRow;
	virtualRow: VirtualItem;
	onEdit: (expense: ExpenseRow) => void;
	onDelete: (expense: ExpenseRow) => void;
}

export function ExpensesTableRow({
	expense,
	virtualRow,
	onEdit,
	onDelete,
}: ExpensesTableRowProps) {
	const name = expenseName(expense);
	const date = formatDate(expense.expense_date);
	const amount = formatCurrency(expense.amount);
	const payee = expense.vendor_name;
	const property = expensePropertyName(expense);
	const unitLabel =
		expense.unit_id === null
			? "Whole property"
			: (formatUnitLabel(expense.unit_number) ?? "Unnamed unit");
	// Extracted so TypeScript narrows it into the Link (a property access is
	// not narrowed there).
	const maintenanceRequestId = expense.maintenance_request_id;

	return (
		<tr
			data-index={virtualRow.index}
			aria-rowindex={virtualRow.index + 2}
			role="row"
			style={getVirtualRowStyle(virtualRow)}
			className={cn(VIRTUAL_ROW_CLASS, "hover:bg-muted/50 transition-colors")}
		>
			<td className={cn(EXPENSE_COLUMN_CLASS.date, "px-4 py-0")} role="cell">
				<span className="text-sm text-foreground">{date}</span>
			</td>
			<td className={cn(EXPENSE_COLUMN_CLASS.expense, "px-4 py-0")} role="cell">
				<div className="min-w-0 flex-1">
					<div className="flex min-w-0 items-center">
						{/* The visible text leads the name (label in name); the date
						    and amount tell rows with the same description apart. */}
						<button
							type="button"
							onClick={() => onEdit(expense)}
							aria-label={`${name}, ${date}, ${amount}`}
							className="text-left truncate text-sm font-medium text-foreground hover:text-primary-text hover:underline transition-colors"
						>
							{name}
						</button>
						{expense.recurrence_id ? (
							<Badge variant="outline" className="ml-2 shrink-0">
								<Repeat aria-hidden="true" />
								Recurring
							</Badge>
						) : null}
					</div>
					{/* Below sm the Date column is hidden, so the date leads; below
					    lg the Property column is hidden, so the property follows. */}
					<div className="truncate text-xs text-muted-foreground">
						<span className="sm:hidden">
							{joinParts([date, payee || property])}
						</span>
						<span className="hidden sm:inline lg:hidden">
							{joinParts([payee, property])}
						</span>
						<span className="hidden lg:inline">{payee}</span>
					</div>
				</div>
			</td>
			<td
				className={cn(EXPENSE_COLUMN_CLASS.property, "px-4 py-0")}
				role="cell"
			>
				<div className="min-w-0">
					<div className="truncate text-sm text-foreground">{property}</div>
					<div className="truncate text-xs text-muted-foreground">
						{unitLabel}
					</div>
				</div>
			</td>
			<td
				className={cn(EXPENSE_COLUMN_CLASS.category, "px-4 py-0")}
				role="cell"
			>
				<span className="truncate text-sm text-muted-foreground">
					{expenseCategoryLabel(expense.category)}
				</span>
			</td>
			<td className={cn(EXPENSE_COLUMN_CLASS.amount, "px-4 py-0")} role="cell">
				<span className="text-sm font-medium tabular-nums text-foreground">
					{amount}
				</span>
			</td>
			<td className={cn(EXPENSE_COLUMN_CLASS.actions, "px-4 py-0")} role="cell">
				{/* A confirmed delete's focus is the page's (useDeleteFocusReturn,
				    C-01): the menu leaves with the row. */}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<IconButton variant="ghost" label={`Actions for ${name}, ${date}`}>
							<MoreHorizontal className="size-4" aria-hidden="true" />
						</IconButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem onSelect={() => onEdit(expense)}>
							<Pencil className="size-4" aria-hidden="true" />
							Edit expense
						</DropdownMenuItem>
						{maintenanceRequestId ? (
							<DropdownMenuItem asChild>
								<Link href={`/maintenance/${maintenanceRequestId}`}>
									<Wrench className="size-4" aria-hidden="true" />
									View maintenance request
								</Link>
							</DropdownMenuItem>
						) : null}
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							onSelect={() => onDelete(expense)}
						>
							<Trash2 className="size-4" aria-hidden="true" />
							Delete expense
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</td>
		</tr>
	);
}
