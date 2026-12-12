"use client";

/**
 * The Recurring tab (66.4 EXP-03, UI-SPEC S4): the owner's recurring expense
 * rules, with Edit and Stop.
 *
 * The table is a plain shadcn `Table`, deliberately NOT virtualized (UI-13):
 * an owner's rules are a handful per property (a mortgage, insurance,
 * property tax, HOA fees), so the virtualized rail stays reserved for the
 * owner lists that grow without bound. The Table's
 * own container is a ScrollRegion, so the table stays keyboard-scrollable
 * when it is wider than the card.
 *
 * Rows arrive sorted (UI-13): rules that still add entries by their next
 * date, then stopped or ended rules, most recently changed first.
 *
 * Only a live rule has actions, Edit and Stop, and Stop asks first (UI-21).
 * An edit changes the entries a rule adds from then on, so a rule that adds
 * no more offers nothing: a stopped rule cannot restart (UI-14, the database
 * refuses it) and an ended one cannot get a later last date
 * (`_expense_rule_safety.sql`). A rule on a soft-deleted property is
 * stopped (`recurrenceStatus`). There is no Delete: a rule's entries stay in
 * the owner's expenses either way.
 */

import { useQuery } from "@tanstack/react-query";
import {
	AlertTriangle,
	CircleStop,
	MoreHorizontal,
	Pencil,
	Plus,
	Repeat,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
} from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { IconButton } from "#components/ui/icon-button";
import { Skeleton } from "#components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import {
	expenseName,
	expensePropertyName,
} from "#hooks/api/query-keys/expense-mappers";
import {
	type ExpenseRecurrenceRow,
	expenseRecurrenceQueries,
	type RecurrenceStatus,
	recurrenceStatus,
} from "#hooks/api/query-keys/expense-recurrence-keys";
import {
	isEditTargetGone,
	useStopExpenseRecurrenceMutation,
} from "#hooks/api/use-expense-mutations";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import { formatDate } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { createLogger } from "#lib/frontend-logger";
import { formatCurrency } from "#lib/utils/currency";
import { EditRecurrenceDialog } from "./edit-recurrence-dialog";
import { EXPENSE_FREQUENCY_LABELS } from "./expense-frequency-options";

const logger = createLogger({ component: "RecurringExpensesCard" });

/**
 * The columns before Actions, each class applied to its header and its
 * cells (UI-SPEC S4: Property from md, Repeats and Next entry from sm).
 * Repeats, Next entry and Amount keep one line at their content's width.
 * Expense and Property split the room left over evenly, as the Expenses
 * tab's two flex-1 columns do, and truncate within it: `max-w-0` drops
 * their minimum to zero so a long name can't widen the table, and below md,
 * where Property is hidden, Expense takes all of it. Without its own share,
 * the auto table layout squeezed Property to its longest word, and a
 * property name wrapped onto one line per word.
 */
const COLUMNS = [
	{ label: "Expense", className: "w-full md:w-1/2 max-w-0 px-4" },
	{ label: "Property", className: "hidden md:table-cell w-1/2 max-w-0 px-4" },
	{
		label: "Repeats",
		className: "hidden sm:table-cell px-4 whitespace-nowrap",
	},
	{
		label: "Next entry",
		className: "hidden sm:table-cell px-4 whitespace-nowrap",
	},
	{ label: "Amount", className: "px-4 text-right whitespace-nowrap" },
] as const;

/**
 * The rule's state as its row prints it: the next date for a live rule
 * (shown as a plain date in the Next entry column), else a badge's text.
 */
function stateText(
	rule: ExpenseRecurrenceRow,
	status: RecurrenceStatus,
): string {
	switch (status) {
		case "live":
			return `Next ${formatDate(rule.next_due_date)}`;
		case "stopped":
			return "Stopped";
		case "ended":
			// An ended rule has a last date: it is past it (recurrenceStatus).
			return rule.end_date === null
				? "Ended"
				: `Ended ${formatDate(rule.end_date)}`;
	}
}

export function RecurringExpensesCard({
	onAddExpense,
}: {
	/**
	 * Opens the expense dialog; null with no active property, where the empty
	 * state offers the property first (a rule is recorded on one).
	 */
	onAddExpense: (() => void) | null;
}) {
	const headingId = useId();
	// Where focus lands after a confirmed stop (Accessibility Contract): the
	// menu that opened the confirmation has closed, and the row's menu
	// changes under it.
	const headingRef = useRef<HTMLHeadingElement>(null);
	const stopFocus = useDeleteFocusReturn(headingRef);
	const rulesQuery = useQuery(expenseRecurrenceQueries.list());
	const stopRule = useStopExpenseRecurrenceMutation();
	const [stopping, setStopping] = useState<ExpenseRecurrenceRow | null>(null);
	// The rule being edited stays set while the dialog animates closed.
	const [editing, setEditing] = useState<ExpenseRecurrenceRow | null>(null);
	const [editOpen, setEditOpen] = useState(false);
	// The confirmation stays open while the stop is in flight: AlertDialog's
	// confirm button closes it on click, which this refuses until the write
	// settles, so the button can show its pending label.
	const stopInFlight = useRef(false);

	const confirmStop = async () => {
		if (!stopping || stopInFlight.current) return;
		stopInFlight.current = true;
		try {
			await stopRule.mutateAsync(stopping.id);
			stopFocus.markConfirmed();
			stopInFlight.current = false;
			setStopping(null);
		} catch (error) {
			stopInFlight.current = false;
			// Stopped meanwhile: the hook said so and reads the rules again;
			// nothing is left to stop.
			if (isEditTargetGone(error)) {
				stopFocus.markConfirmed();
				setStopping(null);
				return;
			}
			// The mutation raised its one sanitized toast message; only log here.
			// The confirmation stays open so the owner can try again or cancel.
			logger.error("Stop recurring expense failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	const rules = rulesQuery.data ?? [];
	// The dialog reads the rule's current values after the list refetches.
	const editingRule = editing
		? (rules.find((rule) => rule.id === editing.id) ?? editing)
		: null;
	// Only a live rule has Edit. One stopped meanwhile (another tab, or its
	// property deleted) or ended (past its last date: the nightly run, or a
	// last date moved earlier in another tab) closes its dialog and says why,
	// since the typed edits go with it. A save closes the dialog first, so
	// the owner's own change of the last date never reads as this.
	const editedRuleStatus =
		editOpen && editingRule !== null ? recurrenceStatus(editingRule) : "live";
	useEffect(() => {
		if (editedRuleStatus === "live") return;
		setEditOpen(false);
		toast.info(
			editedRuleStatus === "stopped"
				? "This recurring expense was stopped, so it can't be edited."
				: "This recurring expense ended, so it can't be edited.",
		);
	}, [editedRuleStatus]);

	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
				<div className="grid min-w-0 gap-1.5">
					{/* A real heading (CardTitle renders a div). tabIndex -1: where
					    focus lands after a confirmed stop. */}
					<h2
						ref={headingRef}
						id={headingId}
						tabIndex={-1}
						data-slot="card-title"
						className="text-base leading-none outline-none"
					>
						Recurring expenses
					</h2>
					<CardDescription>
						Each rule adds an entry on its due date. Stopping a rule keeps the
						entries already added.
					</CardDescription>
				</div>
			</CardHeader>
			<CardContent>
				{rulesQuery.isLoading ? (
					<div className="space-y-2">
						{[0, 1, 2].map((row) => (
							<Skeleton key={row} className="h-12 w-full" />
						))}
					</div>
				) : rulesQuery.isError && rulesQuery.data === undefined ? (
					<Empty>
						<EmptyMedia className="bg-destructive/10 text-destructive-text size-16 rounded-sm mb-6 [&_svg]:size-8">
							<AlertTriangle aria-hidden="true" />
						</EmptyMedia>
						<EmptyHeader>
							{/* Never a raw PostgREST string: handlePostgrestError logged it. */}
							<EmptyTitle>Couldn't load your recurring expenses.</EmptyTitle>
						</EmptyHeader>
						<EmptyContent>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => {
									void rulesQuery.refetch();
								}}
							>
								Try again
							</Button>
						</EmptyContent>
					</Empty>
				) : rules.length === 0 ? (
					<Empty>
						<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
							<Repeat aria-hidden="true" />
						</EmptyMedia>
						<EmptyHeader>
							<EmptyTitle>No recurring expenses</EmptyTitle>
							<EmptyDescription className="mb-0">
								{onAddExpense === null
									? "Add a property first: a recurring expense is recorded against one of your properties."
									: "Turn on Repeat when you add an expense, for costs like a mortgage, insurance or HOA fees."}
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							{onAddExpense === null ? (
								<Button asChild>
									<Link href="/properties/new">
										<Plus aria-hidden="true" className="size-4" />
										Add property
									</Link>
								</Button>
							) : (
								<Button type="button" onClick={onAddExpense}>
									<Plus aria-hidden="true" className="size-4" />
									Add expense
								</Button>
							)}
						</EmptyContent>
					</Empty>
				) : (
					<Table aria-labelledby={headingId}>
						<TableHeader>
							<TableRow>
								{COLUMNS.map((column) => (
									<TableHead key={column.label} className={column.className}>
										{column.label}
									</TableHead>
								))}
								{/* A real cell holding visually hidden text, so the header
								    row names the actions column (ledger F39 precedent). */}
								<TableHead className="w-14 text-right">
									<span className="sr-only">Actions</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rules.map((rule) => (
								<RuleRow
									key={rule.id}
									rule={rule}
									onEdit={(row) => {
										setEditing(row);
										setEditOpen(true);
									}}
									onStop={setStopping}
								/>
							))}
						</TableBody>
					</Table>
				)}
			</CardContent>
			{editingRule ? (
				<EditRecurrenceDialog
					rule={editingRule}
					open={editOpen}
					onOpenChange={setEditOpen}
				/>
			) : null}
			<ConfirmDialog
				open={stopping !== null}
				onOpenChange={(open) => {
					if (!open && !stopInFlight.current) setStopping(null);
				}}
				title="Stop this recurring expense?"
				description={`No more entries will be added for ${
					stopping ? expenseName(stopping) : "this recurring expense"
				}. Entries already added stay in your expenses. To start again, add a new recurring expense.`}
				confirmText="Stop recurring expense"
				confirmVariant="destructive"
				loading={stopRule.isPending}
				onConfirm={() => {
					void confirmStop();
				}}
				{...stopFocus.contentProps}
			/>
		</Card>
	);
}

function RuleRow({
	rule,
	onEdit,
	onStop,
}: {
	rule: ExpenseRecurrenceRow;
	onEdit: (rule: ExpenseRecurrenceRow) => void;
	onStop: (rule: ExpenseRecurrenceRow) => void;
}) {
	const name = expenseName(rule);
	const status = recurrenceStatus(rule);
	const frequency = EXPENSE_FREQUENCY_LABELS[rule.frequency];
	const unitLabel =
		rule.unit_id === null
			? "Whole property"
			: (formatUnitLabel(rule.unit_number) ?? "Unnamed unit");

	return (
		<TableRow>
			<TableCell className={`${COLUMNS[0].className} py-3`}>
				<div className="truncate text-sm font-medium text-foreground">
					{name}
				</div>
				<div className="truncate text-xs text-muted-foreground">
					{rule.vendor_name ? (
						<span className="hidden sm:inline">{rule.vendor_name}</span>
					) : null}
					<span className="sm:hidden">
						{frequency} · {stateText(rule, status)}
					</span>
				</div>
			</TableCell>
			<TableCell className={`${COLUMNS[1].className} py-3`}>
				<div className="truncate text-sm text-foreground">
					{expensePropertyName(rule)}
				</div>
				<div className="truncate text-xs text-muted-foreground">
					{unitLabel}
				</div>
			</TableCell>
			<TableCell
				className={`${COLUMNS[2].className} py-3 text-sm text-foreground`}
			>
				{frequency}
			</TableCell>
			<TableCell className={`${COLUMNS[3].className} py-3 text-sm`}>
				{status === "live" ? (
					formatDate(rule.next_due_date)
				) : (
					<Badge variant="outline">{stateText(rule, status)}</Badge>
				)}
			</TableCell>
			<TableCell
				className={`${COLUMNS[4].className} py-3 text-sm font-medium tabular-nums text-foreground`}
			>
				{formatCurrency(rule.amount)}
			</TableCell>
			<TableCell className="w-14 py-3 text-right">
				{/* Only a live rule has actions (see the file comment). */}
				{status !== "live" ? null : (
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<IconButton variant="ghost" label={`Actions for ${name}`}>
								<MoreHorizontal className="size-4" aria-hidden="true" />
							</IconButton>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem onSelect={() => onEdit(rule)}>
								<Pencil className="size-4" aria-hidden="true" />
								Edit recurring expense
							</DropdownMenuItem>
							<DropdownMenuItem
								variant="destructive"
								onSelect={() => onStop(rule)}
							>
								<CircleStop className="size-4" aria-hidden="true" />
								Stop recurring expense
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				)}
			</TableCell>
		</TableRow>
	);
}
