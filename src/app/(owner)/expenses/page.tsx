"use client";

/**
 * The Expenses page (66.4 EXP-01, EXP-03, UI-SPEC S1): every cost the owner
 * records, across properties, with its filters in the URL and the recurring
 * rules in a second tab.
 *
 * - Tabs and filters are nuqs state (UI-02, UI-03), so property detail's
 *   "View all expenses" lands filtered (`?property=<id>`) and a reload keeps
 *   both. Filters replace history: Back leaves the page, not each tweak.
 * - The list is filtered on the server, latest date first, with the exact count
 *   of every match (never `rows.length`), and stops at 1000 with a note.
 * - Add and edit open the one ExpenseDialog (UI-05); delete asks first and
 *   soft-deletes (UI-21). There are no totals here: they belong to the
 *   Expense Report, which the header links to (UI-01).
 *
 * - A soft-deleted property keeps its expenses (D-28): they stay listed,
 *   editable and deletable here, named "Name (deleted)", and the property
 *   filter offers each deleted property after the active ones. With no
 *   active property the page still lists them; only adding asks for a
 *   property first.
 *
 * Data loads in the browser; the (owner) route group renders no gate, so
 * `/expenses` is private only through PRIVATE_ROUTE_PREFIXES.
 */

import { useQuery } from "@tanstack/react-query";
import {
	AlertTriangle,
	Building2,
	FileText,
	Loader2,
	Plus,
	Receipt,
	X,
} from "lucide-react";
import Link from "next/link";
import { parseAsString, useQueryState } from "nuqs";
import { useEffect, useRef, useState } from "react";
import { EXPENSE_CATEGORY_OPTIONS } from "#components/expenses/expense-category-options";
import { ExpenseDialog } from "#components/expenses/expense-dialog";
import { ExpensesTable } from "#components/expenses/expenses-table";
import { ReceiptPhotoButton } from "#components/expenses/receipt-photo-button";
import { RecurringExpensesCard } from "#components/expenses/recurring-expenses-card";
import { DateRangePicker } from "#components/shared/date-range-picker";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader } from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Skeleton } from "#components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs";
import {
	type ExpenseRow,
	expenseQueries,
} from "#hooks/api/query-keys/expense-keys";
import { expenseName } from "#hooks/api/query-keys/expense-mappers";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { useDeleteExpenseMutation } from "#hooks/api/use-expense-mutations";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import { DiagnosticError } from "#lib/diagnostic-error";
import { pluralNoun } from "#lib/formatters/count";
import {
	formatDate,
	formatLocalYmd,
	parseLocalYmd,
} from "#lib/formatters/date";
import { createLogger } from "#lib/frontend-logger";
import { expensesTabParser, toExpensesTab } from "#lib/routes/page-tab-param";
import { formatCurrency, formatNumber } from "#lib/utils/currency";
import { uuidSchema } from "#lib/validation/common";
import { isExpenseCategory } from "../../../../supabase/functions/_shared/expense-categories";
import { POSTGREST_MAX_ROWS } from "../../../../supabase/functions/_shared/read-all-pages";
import { propertyReportName } from "../../../../supabase/functions/_shared/tax-year-reports";

const logger = createLogger({ component: "ExpensesPage" });

// The Selects' "no filter" value. A property id is a UUID, and the module
// check below keeps it out of the category slugs, so `?category=all` and a
// real value can never mean the same thing.
const ALL = "all";
if (isExpenseCategory(ALL)) {
	throw new DiagnosticError(
		"The ALL sentinel collides with an expense category slug",
	);
}

const FILTER_HISTORY = { history: "replace" as const };

const PAGE_DESCRIPTION =
	"Every cost you record for your rentals, by property and category.";

/** The first-load skeleton (States Matrix S1): header, tabs, filters, list. */
function ExpensesPageSkeleton() {
	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
				<div className="space-y-2">
					<Skeleton className="h-8 w-40" />
					<Skeleton className="h-4 w-64" />
				</div>
				<Skeleton className="h-11 w-36" />
			</div>
			<Skeleton className="h-9 w-56 mb-4" />
			<Skeleton className="h-22 w-full mb-6" />
			<Card>
				<div className="space-y-2 p-4">
					{[0, 1, 2, 3, 4, 5].map((row) => (
						<Skeleton key={row} className="h-14 w-full" />
					))}
				</div>
			</Card>
		</div>
	);
}

/** The delete confirmation's description (Copywriting Contract). */
function deleteDescription(expense: ExpenseRow): string {
	const base = `${expenseName(expense)}, ${formatCurrency(expense.amount)} on ${formatDate(expense.expense_date)}. It's removed from your expenses and reports. Receipts attached to it stay in your Documents vault.`;
	if (expense.recurrence_id) return `${base} This entry won't be added again.`;
	// One part of a receipt: the rest of it stays recorded.
	if (expense.split_id) {
		return `${base} The other parts of this split receipt stay.`;
	}
	return base;
}

export default function ExpensesPage() {
	const [activeTab, setActiveTab] = useQueryState("tab", expensesTabParser);
	const [propertyParam, setPropertyParam] = useQueryState(
		"property",
		parseAsString.withOptions(FILTER_HISTORY),
	);
	const [categoryParam, setCategoryParam] = useQueryState(
		"category",
		parseAsString.withOptions(FILTER_HISTORY),
	);
	const [fromParam, setFromParam] = useQueryState(
		"from",
		parseAsString.withOptions(FILTER_HISTORY),
	);
	const [toParam, setToParam] = useQueryState(
		"to",
		parseAsString.withOptions(FILTER_HISTORY),
	);

	// The URL is input: a value that is not a property id, a category slug or
	// a YYYY-MM-DD day filters nothing, and the effect below drops it from
	// the address bar so the URL matches what the list shows.
	const propertyId =
		propertyParam !== null && uuidSchema.safeParse(propertyParam).success
			? propertyParam
			: null;
	const category =
		categoryParam !== null && isExpenseCategory(categoryParam)
			? categoryParam
			: null;
	const fromDate = parseLocalYmd(fromParam);
	const toDate = parseLocalYmd(toParam);
	const fromDay = fromDate ? formatLocalYmd(fromDate) : null;
	const toDay = toDate ? formatLocalYmd(toDate) : null;
	// A range given backwards (from after to) filters the days between the
	// two, and the effect below swaps them in the address bar.
	// The picker shows the same range the list filters on.
	const rangeReversed = fromDay !== null && toDay !== null && fromDay > toDay;
	const from = rangeReversed ? toDay : fromDay;
	const to = rangeReversed ? fromDay : toDay;
	const rangeStart = rangeReversed ? toDate : fromDate;
	const rangeEnd = rangeReversed ? fromDate : toDate;
	const hasFilters =
		propertyId !== null || category !== null || from !== null || to !== null;

	const propertiesQuery = useQuery(propertyQueries.selectOptions());
	const properties = propertiesQuery.data ?? [];
	const deletedPropertiesQuery = useQuery(
		propertyQueries.deletedSelectOptions(),
	);
	const deletedProperties = deletedPropertiesQuery.data ?? [];
	// New expenses are recorded on an active property; with none, the add
	// buttons offer a property first. Expenses kept on deleted properties
	// still list, filter, edit and delete.
	const noActiveProperty = propertiesQuery.isSuccess && properties.length === 0;

	const propertyRejected = propertyParam !== null && propertyId === null;
	// A `?property=` id that is none of the owner's properties, active or
	// deleted, would filter to nothing under an "All properties" label: it is
	// dropped once both lists have settled. Cached lists can predate a
	// property added since (another tab): they are read again first, and the
	// id is dropped only if the lists read since this page opened miss it.
	const propertyMissing =
		propertyId !== null &&
		propertiesQuery.isSuccess &&
		deletedPropertiesQuery.isSuccess &&
		!propertiesQuery.isFetching &&
		!deletedPropertiesQuery.isFetching &&
		!properties.some((property) => property.id === propertyId) &&
		!deletedProperties.some((property) => property.id === propertyId);
	const listsReadHere =
		propertiesQuery.isFetchedAfterMount &&
		deletedPropertiesQuery.isFetchedAfterMount;
	const propertyUnknown = propertyMissing && listsReadHere;
	// The filter's own label while its property is in neither list yet (66.4-22
	// review cycle 28): the trigger showed nothing over a list already
	// filtered to it while the lists loaded, and for good when one failed.
	const propertyUnlisted =
		propertyId !== null &&
		!properties.some((property) => property.id === propertyId) &&
		!deletedProperties.some((property) => property.id === propertyId);
	const unlistedPropertyLabel =
		propertiesQuery.isError || deletedPropertiesQuery.isError
			? "Property name unavailable"
			: "Loading property…";
	const refetchProperties = propertiesQuery.refetch;
	const refetchDeletedProperties = deletedPropertiesQuery.refetch;
	useEffect(() => {
		if (!propertyMissing || listsReadHere) return;
		void refetchProperties();
		void refetchDeletedProperties();
	}, [
		propertyMissing,
		listsReadHere,
		refetchProperties,
		refetchDeletedProperties,
	]);
	const categoryRejected = categoryParam !== null && category === null;
	const fromRejected = fromParam !== null && fromDay === null;
	const toRejected = toParam !== null && toDay === null;
	useEffect(() => {
		if (propertyRejected || propertyUnknown) void setPropertyParam(null);
		if (categoryRejected) void setCategoryParam(null);
		if (fromRejected) void setFromParam(null);
		if (toRejected) void setToParam(null);
		if (rangeReversed) {
			void setFromParam(from);
			void setToParam(to);
		}
	}, [
		propertyRejected,
		propertyUnknown,
		categoryRejected,
		fromRejected,
		toRejected,
		rangeReversed,
		from,
		to,
		setPropertyParam,
		setCategoryParam,
		setFromParam,
		setToParam,
	]);

	const clearFilters = () => {
		void setPropertyParam(null);
		void setCategoryParam(null);
		void setFromParam(null);
		void setToParam(null);
	};

	const expensesQuery = useQuery({
		...expenseQueries.filtered({
			propertyId,
			category,
			from,
			to,
			limit: POSTGREST_MAX_ROWS,
			offset: 0,
		}),
		enabled: activeTab === "expenses",
	});
	const rows = expensesQuery.data?.rows ?? [];
	const total = expensesQuery.data?.total ?? 0;
	// Whether the result on screen is the current filters' own. The previous
	// filters' rows stay on screen while the new ones load (keepPreviousData),
	// so only a current result decides an empty state, the count and the
	// max_rows note (66.4-22 review cycles 31 and 35: the count re-announced
	// the previous filters' total, and two flags said this one thing).
	const current =
		expensesQuery.data !== undefined && !expensesQuery.isPlaceholderData;

	const [addOpen, setAddOpen] = useState(false);
	const [photo, setPhoto] = useState<File | null>(null);
	// The row being edited stays set while the dialog animates closed.
	const [editing, setEditing] = useState<ExpenseRow | null>(null);
	const [editOpen, setEditOpen] = useState(false);
	// The dialog reads the row's current values after a save refetches it.
	// The latest row read is kept: once a save moves the row out of the
	// filtered list, the dialog is handed that row, never the one Edit was
	// clicked on, which a later save would write back.
	const listed = editing
		? rows.find((row) => row.id === editing.id)
		: undefined;
	if (listed !== undefined && listed !== editing) setEditing(listed);
	const editingRow = listed ?? editing;

	// C-01: the deleted row and its menu leave the list, so a confirmed delete
	// sends focus to the list's heading, which stays through every state.
	const listHeadingRef = useRef<HTMLHeadingElement>(null);
	const deleteFocus = useDeleteFocusReturn(listHeadingRef);
	const deleteExpense = useDeleteExpenseMutation();
	const [deleting, setDeleting] = useState<ExpenseRow | null>(null);
	// The confirmation stays open while the delete is in flight, so its button
	// shows the pending label, and stays open on a failure (the mutation's
	// toast explains it).
	const deleteInFlight = useRef(false);

	const confirmDelete = async () => {
		if (!deleting || deleteInFlight.current) return;
		deleteInFlight.current = true;
		try {
			await deleteExpense.mutateAsync(deleting.id);
			deleteFocus.markConfirmed();
			deleteInFlight.current = false;
			setDeleting(null);
		} catch (error) {
			// The mutation raised its one sanitized toast message; only log here.
			deleteInFlight.current = false;
			logger.error("Delete expense failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	if (propertiesQuery.isLoading) return <ExpensesPageSkeleton />;

	const pageTitle = (
		<div>
			<h1 className="typography-h1">Expenses</h1>
			<p className="mb-0 mt-1 text-sm text-muted-foreground">
				{PAGE_DESCRIPTION}
			</p>
		</div>
	);

	const openAdd = () => {
		setPhoto(null);
		setAddOpen(true);
	};
	const openAddWithPhoto = (taken: File) => {
		setPhoto(taken);
		setAddOpen(true);
	};
	// Where adding starts with no active property: the property first.
	const addPropertyButton = (
		<Button asChild>
			<Link href="/properties/new">
				<Plus className="size-4" aria-hidden="true" />
				Add property
			</Link>
		</Button>
	);

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<BlurFade delay={0.1}>
				<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
					{pageTitle}
					<div className="flex flex-wrap items-center gap-2">
						<Button variant="outline" asChild>
							<Link href="/reports/expenses">
								<FileText className="size-4" aria-hidden="true" />
								Expense Report
							</Link>
						</Button>
						{noActiveProperty ? (
							addPropertyButton
						) : (
							<>
								<ReceiptPhotoButton onPhoto={openAddWithPhoto}>
									Photograph a receipt
								</ReceiptPhotoButton>
								<Button type="button" onClick={openAdd}>
									<Plus className="size-4" aria-hidden="true" />
									Add expense
								</Button>
							</>
						)}
					</div>
				</div>
			</BlurFade>

			<Tabs
				value={activeTab}
				onValueChange={(value) => {
					void setActiveTab(toExpensesTab(value));
				}}
				className="w-full"
			>
				<TabsList className="mb-4">
					<TabsTrigger value="expenses">Expenses</TabsTrigger>
					<TabsTrigger value="recurring">Recurring</TabsTrigger>
				</TabsList>

				<TabsContent value="expenses" className="space-y-6">
					<Card>
						<CardContent>
							<div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-[220px_220px_260px_auto] items-end">
								<Select
									value={propertyId ?? ALL}
									onValueChange={(value) => {
										void setPropertyParam(value === ALL ? null : value);
									}}
								>
									<SelectTrigger aria-label="Filter by property">
										<SelectValue placeholder="All properties" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={ALL}>All properties</SelectItem>
										{properties.map((property) => (
											<SelectItem key={property.id} value={property.id}>
												{property.name}
											</SelectItem>
										))}
										{deletedProperties.map((property) => (
											<SelectItem key={property.id} value={property.id}>
												{propertyReportName(property.name, "inactive")}
											</SelectItem>
										))}
										{propertyUnlisted && propertyId !== null ? (
											<SelectItem value={propertyId}>
												{unlistedPropertyLabel}
											</SelectItem>
										) : null}
									</SelectContent>
								</Select>
								<Select
									value={category ?? ALL}
									onValueChange={(value) => {
										void setCategoryParam(value === ALL ? null : value);
									}}
								>
									<SelectTrigger aria-label="Filter by category">
										<SelectValue placeholder="All categories" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={ALL}>All categories</SelectItem>
										{EXPENSE_CATEGORY_OPTIONS.map((option) => (
											<SelectItem key={option.value} value={option.value}>
												{option.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<DateRangePicker
									value={{ from: rangeStart, to: rangeEnd }}
									onChange={(range) => {
										void setFromParam(
											range.from ? formatLocalYmd(range.from) : null,
										);
										void setToParam(range.to ? formatLocalYmd(range.to) : null);
									}}
									placeholder="Any date"
									aria-label="Filter by date range"
								/>
								{hasFilters ? (
									<Button
										type="button"
										variant="ghost"
										className="justify-self-start"
										onClick={clearFilters}
									>
										<X className="size-4" aria-hidden="true" />
										Clear filters
									</Button>
								) : null}
							</div>
						</CardContent>
					</Card>

					<Card aria-busy={expensesQuery.isFetching}>
						<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
							{/* A real heading (CardTitle renders a div), sized as
							    CardTitle. tabIndex -1: where focus lands after a
							    confirmed delete. The count is a live region, so a
							    filter change announces the new count. */}
							<h2
								ref={listHeadingRef}
								tabIndex={-1}
								data-slot="card-title"
								className="flex items-center gap-2 text-base leading-none outline-none"
							>
								<span role="status">
									{current
										? `${formatNumber(total)} ${pluralNoun(total, "expense")}`
										: "Expenses"}
								</span>
								{expensesQuery.isFetching && !expensesQuery.isLoading ? (
									<Loader2
										className="size-4 animate-spin text-muted-foreground"
										aria-hidden="true"
									/>
								) : null}
							</h2>
						</CardHeader>
						{current && total > rows.length ? (
							<p className="mb-0 px-6 text-xs text-muted-foreground">
								{`Showing the ${formatNumber(POSTGREST_MAX_ROWS)} latest-dated of ${formatNumber(total)} ${pluralNoun(total, "expense")}. Narrow the dates to see earlier ones.`}
							</p>
						) : null}
						<CardContent className="px-0">
							{expensesQuery.isLoading ? (
								<div className="space-y-2 p-4">
									{[0, 1, 2, 3, 4, 5].map((row) => (
										<Skeleton key={row} className="h-14 w-full" />
									))}
								</div>
							) : expensesQuery.isError && expensesQuery.data === undefined ? (
								<Empty>
									<EmptyMedia className="bg-destructive/10 text-destructive-text size-16 rounded-sm mb-6 [&_svg]:size-8">
										<AlertTriangle aria-hidden="true" />
									</EmptyMedia>
									<EmptyHeader>
										{/* Never a raw PostgREST string: handlePostgrestError
										    logged it. */}
										<EmptyTitle>Couldn't load your expenses.</EmptyTitle>
									</EmptyHeader>
									<EmptyContent>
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
									</EmptyContent>
								</Empty>
							) : current &&
								rows.length === 0 &&
								!hasFilters &&
								noActiveProperty ? (
								// An expense is recorded on a property: with no expenses
								// and no active property, the property first.
								<Empty>
									<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
										<Building2 aria-hidden="true" />
									</EmptyMedia>
									<EmptyHeader>
										<EmptyTitle>Add a property first</EmptyTitle>
										<EmptyDescription className="mb-0">
											Expenses are recorded against one of your properties.
										</EmptyDescription>
									</EmptyHeader>
									<EmptyContent>{addPropertyButton}</EmptyContent>
								</Empty>
							) : current && rows.length === 0 && !hasFilters ? (
								<Empty>
									<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
										<Receipt aria-hidden="true" />
									</EmptyMedia>
									<EmptyHeader>
										<EmptyTitle>No expenses yet</EmptyTitle>
										<EmptyDescription className="mb-0">
											Record what your rentals cost: mortgage interest,
											insurance, property tax, HOA fees, utilities, repairs and
											more. Every expense counts in your reports.
										</EmptyDescription>
									</EmptyHeader>
									<EmptyContent>
										<Button type="button" onClick={openAdd}>
											<Plus className="size-4" aria-hidden="true" />
											Add expense
										</Button>
									</EmptyContent>
								</Empty>
							) : current && rows.length === 0 ? (
								<Empty>
									<EmptyHeader>
										<EmptyTitle>No expenses match these filters</EmptyTitle>
									</EmptyHeader>
									<EmptyContent>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onClick={clearFilters}
										>
											Clear filters
										</Button>
									</EmptyContent>
								</Empty>
							) : (
								<ExpensesTable
									expenses={rows}
									onEdit={(expense) => {
										setEditing(expense);
										setEditOpen(true);
									}}
									onDelete={setDeleting}
								/>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="recurring">
					<RecurringExpensesCard
						onAddExpense={noActiveProperty ? null : openAdd}
					/>
				</TabsContent>
			</Tabs>

			<ExpenseDialog
				mode="standalone"
				open={addOpen}
				photo={photo}
				onOpenChange={setAddOpen}
			/>
			{editingRow ? (
				<ExpenseDialog
					mode="edit"
					expense={editingRow}
					open={editOpen}
					onOpenChange={setEditOpen}
				/>
			) : null}
			<ConfirmDialog
				open={deleting !== null}
				onOpenChange={(open) => {
					if (!open && !deleteInFlight.current) setDeleting(null);
				}}
				title="Delete this expense?"
				description={deleting ? deleteDescription(deleting) : ""}
				confirmText="Delete expense"
				confirmVariant="destructive"
				loading={deleteExpense.isPending}
				onConfirm={() => {
					void confirmDelete();
				}}
				{...deleteFocus.contentProps}
			/>
		</div>
	);
}
