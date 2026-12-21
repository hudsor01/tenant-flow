"use client";

/**
 * The one expense form (66.4 D-23, UI-SPEC S2): every entry point records
 * and edits an expense here, and every save goes through the expense
 * factories (useCreateExpenseMutation, useUpdateExpenseMutation,
 * useCreateExpenseRecurrenceMutation), whose callbacks raise the one toast message.
 *
 * MODES (the host owns the trigger and the open state):
 *   - standalone (/expenses): Property and Unit selects; Repeat allowed.
 *   - property (property detail): the property is locked; Unit select;
 *     Repeat allowed, except on a soft-deleted property (no rule can be
 *     added to one).
 *   - maintenance (maintenance detail): property and unit locked from the
 *     request, category Repairs and payee = the assigned vendor (both
 *     editable); no Repeat (a repair is a one-off, and the rule RPC takes no
 *     request).
 *   - edit: the row's values; a maintenance-linked row, an entry of a
 *     recurring expense (it stays on its rule's property and unit) or a row
 *     on an inactive property keeps its property and unit. No Repeat (D-09:
 *     an entry never becomes a rule). Receipts sit under the form.
 *
 * An add takes receipts in the form (fix list P3 UX-11): the files wait in the
 * form, and once the expense is saved they upload to expense/<id>/ and the
 * dialog closes. Only when one fails does the dialog stay, on a step that
 * retries the files alone (ExpenseReceiptsRetry). A recurring expense takes
 * no receipts: its entries do, once added.
 *
 * The form state lives in ExpenseForm, which mounts inside DialogContent:
 * Radix unmounts the content on close, so each opening starts from fresh
 * defaults (today's date, the request's current vendor) and closing resets
 * the form and its receipts without extra code. An add can't be closed while
 * it saves and uploads.
 */

import { useSelector } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { z } from "zod";
import { DocumentsSection } from "#components/documents/documents-section";
import { useDocumentUpload } from "#components/documents/use-document-upload";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Separator } from "#components/ui/separator";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { expensePropertyName } from "#hooks/api/query-keys/expense-mappers";
import { expenseRecurrenceQueries } from "#hooks/api/query-keys/expense-recurrence-keys";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import {
	isEditTargetGone,
	useCreateExpenseMutation,
	useCreateExpenseRecurrenceMutation,
	useUpdateExpenseMutation,
} from "#hooks/api/use-expense-mutations";
import { useLocalToday } from "#hooks/use-local-today";
import { useUnsavedChangesWarning } from "#hooks/use-unsaved-changes";
import { parseLocalYmd } from "#lib/formatters/date";
import { joinPresent } from "#lib/formatters/text";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { expenseDateRefusal } from "#lib/validation/expense-refusals";
import {
	type EntryDateBound,
	type ExpenseRecurrenceFormValues,
	makeExpenseFormSchema,
	makeExpenseRecurrenceFormSchema,
	recurrenceEntryDateBound,
} from "#lib/validation/expenses";
import type { Property } from "#types/core";
import { propertyReportName } from "../../../supabase/functions/_shared/tax-year-reports";
import {
	clearServerRefusal,
	ExpenseAmountInput,
	ExpenseCategorySelect,
	ExpenseDateInput,
	ExpenseDescriptionInput,
	ExpenseFrequencySelect,
	ExpenseLastDateInput,
	ExpensePayeeInput,
	ExpensePropertySelect,
	ExpenseUnitSelect,
	expenseUnitChoices,
	withoutServerRefusal,
	withServerRefusal,
} from "./expense-form-fields";
import {
	ExpenseReceiptsPicker,
	ExpenseReceiptsRetry,
	type UnsentReceipts,
} from "./expense-receipts";

const logger = createLogger({ component: "ExpenseDialog" });

type ExpenseDialogMode =
	| { mode: "standalone" }
	| {
			mode: "property";
			propertyId: string;
			propertyName: string;
			/**
			 * The property's status: a soft-deleted one (reachable by its detail
			 * URL) is named "(deleted)" and takes no Repeat, which
			 * create_expense_recurrence refuses on it.
			 */
			propertyStatus: Property["status"];
	  }
	| {
			mode: "maintenance";
			maintenanceRequestId: string;
			propertyId: string;
			unitId: string;
			propertyName: string | null;
			unitNumber: string | null;
			vendorName: string | null;
	  }
	| { mode: "edit"; expense: ExpenseRow };

type ExpenseDialogProps = ExpenseDialogMode & {
	open: boolean;
	onOpenChange: (open: boolean) => void;
};

/** The form's values: one expense, plus the Repeat block's three fields. */
type ExpenseDialogValues = ExpenseRecurrenceFormValues & { repeat: boolean };

/**
 * An edited entry of a recurring expense: the date it was saved with and the
 * latest date its rule lets it move to (`recurrenceEntryDateBound`).
 */
interface EntryDateLimit {
	savedDate: string;
	bound: EntryDateBound;
}

/**
 * The form-level onChange schema: the expense schema, or the recurring one
 * (with its 12-month first-date bound on the owner's day) while Repeat is
 * on, and for an entry of a recurring expense moved to another date, its
 * rule's bound (the entry trigger checks a changed date only). Issues keep
 * their field paths, so each renders under its field.
 */
function makeDialogSchema(
	today: string,
	savedDate: string | undefined,
	entryLimit: EntryDateLimit | null,
) {
	const recurring = makeExpenseRecurrenceFormSchema(today);
	const single = makeExpenseFormSchema(savedDate);
	return z.custom<ExpenseDialogValues>().superRefine((values, ctx) => {
		const result = (values.repeat ? recurring : single).safeParse(values);
		if (!result.success) {
			for (const issue of result.error.issues) {
				ctx.addIssue({
					code: "custom",
					message: issue.message,
					path: issue.path,
				});
			}
			return;
		}
		if (
			entryLimit !== null &&
			values.expense_date !== entryLimit.savedDate &&
			values.expense_date > entryLimit.bound.latest
		) {
			ctx.addIssue({
				code: "custom",
				message: entryLimit.bound.message,
				path: ["expense_date"],
			});
		}
	});
}

function makeDefaultValues(
	props: ExpenseDialogMode,
	today: string,
): ExpenseDialogValues {
	const blank: ExpenseDialogValues = {
		amount: "",
		expense_date: today,
		property_id: "",
		unit_id: null,
		category: "",
		vendor_name: "",
		description: "",
		repeat: false,
		frequency: "monthly",
		end_date: "",
	};
	switch (props.mode) {
		case "standalone":
			return blank;
		case "property":
			return { ...blank, property_id: props.propertyId };
		case "maintenance":
			return {
				...blank,
				property_id: props.propertyId,
				unit_id: props.unitId,
				// A cost recorded on a maintenance request is a repair (D-17).
				category: "repairs",
				vendor_name: props.vendorName ?? "",
			};
		case "edit": {
			const { expense } = props;
			return {
				...blank,
				amount: expense.amount.toFixed(2),
				expense_date: expense.expense_date,
				property_id: expense.property_id,
				unit_id: expense.unit_id,
				category: expense.category,
				vendor_name: expense.vendor_name ?? "",
				description: expense.description ?? "",
			};
		}
	}
}

/** One expense's fields of the form's values, the Repeat block's apart. */
function expenseValues(
	value: ExpenseDialogValues,
): Omit<ExpenseDialogValues, "repeat" | "frequency" | "end_date"> {
	return {
		amount: value.amount,
		expense_date: value.expense_date,
		property_id: value.property_id,
		unit_id: value.unit_id,
		category: value.category,
		vendor_name: value.vendor_name,
		description: value.description,
	};
}

/** "Maple Court, Unit 4B", dropping a part that is unknown. */
function dialogDescription(props: ExpenseDialogMode): string {
	switch (props.mode) {
		case "standalone":
			return "Record a cost for one of your rentals.";
		case "property":
			return `Record a cost for ${propertyReportName(props.propertyName, props.propertyStatus)}.`;
		case "maintenance": {
			const location = joinPresent(
				[props.propertyName, formatUnitLabel(props.unitNumber)],
				", ",
			);
			return location
				? `Record a cost for this maintenance request at ${location}.`
				: "Record a cost for this maintenance request.";
		}
		case "edit": {
			const { expense } = props;
			const unit =
				expense.unit_id === null
					? "Whole property"
					: formatUnitLabel(expense.unit_number);
			const location = joinPresent([expensePropertyName(expense), unit], ", ");
			if (expense.maintenance_request_id !== null) {
				return location
					? `Linked to a maintenance request at ${location}.`
					: "Linked to a maintenance request.";
			}
			if (expense.recurrence_id !== null) {
				return location
					? `From a recurring expense at ${location}.`
					: "From a recurring expense.";
			}
			return location ? `${location}.` : "";
		}
	}
}

/** Months between entries, as the generator steps (`+ interval`). */
const FREQUENCY_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 } as const;

/** Four years of entries: every month a rule lands in, a leap day included. */
const OPEN_ENDED_MONTHS = 48;

/**
 * Whether an entry ever falls on a month's last day instead of the first
 * date's day: some entry, through the last date (or four years of them with
 * none), lands in a month shorter than that day. Real months, leap years
 * included (66.4-22 review cycles 28 and 30: the note showed for any day
 * past the 28th, then counted every February as 28 days and ignored the
 * last date).
 */
function landsInShorterMonth(
	day: Date,
	lastDate: Date | undefined,
	frequency: keyof typeof FREQUENCY_MONTHS,
): boolean {
	const step = FREQUENCY_MONTHS[frequency];
	for (let months = 0; months < OPEN_ENDED_MONTHS; months += step) {
		const year = day.getFullYear();
		const month = day.getMonth() + months;
		// Day 0 of the next month: this month's last day.
		const monthLength = new Date(year, month + 1, 0).getDate();
		const entry = new Date(year, month, Math.min(day.getDate(), monthLength));
		if (lastDate !== undefined && entry > lastDate) return false;
		if (monthLength < day.getDate()) return true;
	}
	return false;
}

/**
 * Helper text under First date while Repeat is on (UI-SPEC S2). A past first
 * date adds its entries now, through today or through a last date before
 * it, as create_expense_recurrence does (`least(today, end_date)`; 66.4-22
 * review cycle 29: the note said "up to today" over an earlier last date).
 */
function firstDateHelp(
	firstDate: string,
	lastDate: string,
	frequency: keyof typeof FREQUENCY_MONTHS,
	today: string,
): string | undefined {
	const day = parseLocalYmd(firstDate);
	if (day === undefined) return undefined;
	const notes: string[] = [];
	if (firstDate < today) {
		notes.push(
			lastDate !== "" && lastDate >= firstDate && lastDate < today
				? "Entries from this date through the last date are added now, and none after it."
				: "Entries from this date up to today are added now.",
		);
	}
	if (landsInShorterMonth(day, parseLocalYmd(lastDate), frequency)) {
		notes.push(
			frequency === "yearly"
				? "In years without February 29, the entry falls on February 28."
				: "In shorter months, the entry falls on the month's last day.",
		);
	}
	return notes.length > 0 ? notes.join(" ") : undefined;
}

export function ExpenseDialog({
	open,
	onOpenChange,
	...props
}: ExpenseDialogProps) {
	// An add is saving or its receipts are uploading: closing would lose the
	// files, and leaving the page would stop them.
	const [busy, setBusy] = useState(false);
	useUnsavedChangesWarning(busy);
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (next || !busy) onOpenChange(next);
			}}
		>
			<DialogContent>
				<ExpenseForm
					{...props}
					onClose={() => onOpenChange(false)}
					onBusyChange={setBusy}
				/>
			</DialogContent>
		</Dialog>
	);
}

function ExpenseForm({
	onClose,
	onBusyChange,
	...given
}: ExpenseDialogMode & {
	onClose: () => void;
	onBusyChange: (busy: boolean) => void;
}) {
	// The row an edit saved, as the server returned it, and the row the page
	// handed in then. The dialog stays open after a save, and a save that
	// moves the row out of the page's filtered list leaves the page holding
	// the row as it was before (its property, its date): the saved row stands
	// in for that one only. A row the page refetched since is newer than
	// both, a change made elsewhere included, and is read as given. The page
	// hands in the latest row it has read, so the row held at a save is the
	// one it keeps handing in until a refetch replaces it.
	const [saved, setSaved] = useState<{
		row: ExpenseRow;
		over: ExpenseRow;
	} | null>(null);
	const props: ExpenseDialogMode =
		given.mode === "edit" && saved?.over === given.expense
			? { mode: "edit", expense: saved.row }
			: given;
	const today = useLocalToday();
	const formId = useId();
	const createExpense = useCreateExpenseMutation();
	const updateExpense = useUpdateExpenseMutation();
	const createRecurrence = useCreateExpenseRecurrenceMutation();
	const { uploadFiles } = useDocumentUpload();
	const [receipts, setReceipts] = useState<File[]>([]);
	const [uploading, setUploading] = useState(false);
	// Set once the expense is saved and a receipt failed: the form is gone, so
	// a retry can only upload.
	const [unsent, setUnsent] = useState<UnsentReceipts | null>(null);

	const isEdit = props.mode === "edit";
	// An entry of a recurring expense stays on its rule's property and unit:
	// the database refuses a move (23514 "An entry of a recurring expense
	// stays on its property and unit", 20261206174533).
	const recurringEntry =
		props.mode === "edit" && props.expense.recurrence_id !== null;
	// The edit form's lock on the location: a recurring entry, a
	// maintenance-linked row (its location follows the request) and a row on
	// a soft-deleted property show no Property or Unit control, and the
	// update sends neither column (locationLocked). The maintenance and
	// property modes never show the property select through their own mode
	// checks below.
	const locksLocation =
		props.mode === "edit" &&
		(recurringEntry ||
			props.expense.maintenance_request_id !== null ||
			props.expense.property_status === "inactive");
	const showPropertySelect =
		props.mode === "standalone" || (isEdit && !locksLocation);
	const showUnitSelect =
		props.mode === "standalone" ||
		props.mode === "property" ||
		(isEdit && !locksLocation);
	const allowsRepeat =
		props.mode === "standalone" ||
		(props.mode === "property" && props.propertyStatus !== "inactive");

	// The entry's rule bounds its date: the database hands the limit over
	// (`expenseRecurrenceQueries.bounds`, from the helpers the trigger refuses
	// by); until it loads, or for a rule that is not the owner's, the
	// server's refusal is the check (expenseDateRefusal below).
	const recurrenceId =
		props.mode === "edit" ? props.expense.recurrence_id : null;
	// Keyed by the rule, and the app keeps previous data (keepPreviousData):
	// another rule's bounds never stand in while this one's load.
	const boundsQuery = useQuery({
		...expenseRecurrenceQueries.bounds(recurrenceId ?? ""),
		enabled: recurrenceId !== null,
	});
	const bounds = boundsQuery.data;
	const entryBound = bounds ? recurrenceEntryDateBound(bounds) : null;
	const entryLimit: EntryDateLimit | null =
		props.mode === "edit" && entryBound !== null
			? { savedDate: props.expense.expense_date, bound: entryBound }
			: null;

	const schema = makeDialogSchema(
		today,
		props.mode === "edit" ? props.expense.expense_date : undefined,
		entryLimit,
	);
	const form = useAppForm({
		defaultValues: makeDefaultValues(props, today),
		// onChange ONLY, deliberately:
		//  - not onBlur, because the Selects and the Repeat switch set values
		//    without ever blurring a field, and TanStack's `handleSubmit`
		//    early-returns on a stale `canSubmit` before it revalidates: a
		//    filled form would refuse to submit.
		//  - not additionally onSubmit, because submitting runs the onChange,
		//    onBlur and onSubmit validators together; registering the same
		//    schema twice writes the same message under two errorMap keys.
		// `FieldError` only renders for touched fields, and `handleSubmit`
		// touches every field, so an untouched form stays quiet until submit.
		validators: { onChange: schema },
		// The validator above is the form's one check: `handleSubmit` reaches
		// here only once it passes. The values go to the mutation as they are,
		// whose `parseInput` is the write boundary; a value it refuses throws
		// into the catch below (logged, and the hook's toast), never a silent
		// return (66.4-22 review cycle 4).
		onSubmit: async ({ value, formApi }) => {
			try {
				if (props.mode === "edit") {
					// A locked location is the database's to keep: the update
					// leaves property and unit out (locationLocked).
					const row = await updateExpense.mutateAsync({
						...expenseValues(value),
						id: props.expense.id,
						locationLocked: locksLocation,
					});
					// The saved values stay and the form is clean, so Cancel reads
					// Close and the receipts below stay in reach. The defaults stay
					// the row's: the next render builds them from the saved row
					// (saved), which holds these values, so TanStack loads
					// nothing older over the clean form.
					formApi.reset(value, { keepDefaultValues: true });
					if (given.mode === "edit") setSaved({ row, over: given.expense });
					return;
				}
				if (value.repeat) {
					await createRecurrence.mutateAsync({
						...expenseValues(value),
						frequency: value.frequency,
						end_date: value.end_date,
						today,
					});
					onClose();
					return;
				}
				onBusyChange(true);
				const id = await createExpense.mutateAsync({
					...expenseValues(value),
					maintenance_request_id:
						props.mode === "maintenance" ? props.maintenanceRequestId : null,
				});
				if (receipts.length > 0) {
					setUploading(true);
					const { failed } = await uploadFiles({
						entityType: "expense",
						entityId: id,
						files: receipts,
						category: "receipt",
					});
					if (failed.length > 0) {
						setUnsent({ expenseId: id, failed });
						return;
					}
				}
				onClose();
			} catch (error) {
				// A refusal of the date belongs on the date field: the mutation
				// skipped its toast for it with the same reader
				// (`isExpenseDateRefusal`). Every other failure got the
				// mutation's one sanitized toast message. Either way, only log
				// here.
				const refusal = expenseDateRefusal(error);
				if (refusal !== null) {
					// The date's listener clears it on the next change.
					formApi.setFieldMeta("expense_date", withServerRefusal(refusal.copy));
					// An expected refusal the owner fixes on the field, not a
					// failure: logged at info, so it opens no Sentry issue.
					logger.info("Save expense refused on its date", {
						reason: refusal.reason,
					});
					return;
				}
				// An expense deleted meanwhile (another tab): the hook said so,
				// logged it and refreshes its readers; nothing is left to edit.
				// An edit only (66.4-22 review cycle 30): an add matched no row
				// to begin with, and closing would lose what was typed.
				if (props.mode === "edit" && isEditTargetGone(error)) {
					onClose();
					return;
				}
				logger.error("Save expense failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			} finally {
				onBusyChange(false);
			}
		},
	});

	const propertyId = useSelector(form.store, (s) => s.values.property_id);
	const repeat = useSelector(form.store, (s) => s.values.repeat);
	const firstDate = useSelector(form.store, (s) => s.values.expense_date);
	const frequency = useSelector(form.store, (s) => s.values.frequency);
	const lastDate = useSelector(form.store, (s) => s.values.end_date);
	const isDirty = useSelector(form.store, (s) => s.isDirty);

	const propertiesQuery = useQuery({
		...propertyQueries.selectOptions(),
		enabled: showPropertySelect,
	});
	const properties = propertiesQuery.data;
	const unitsQuery = useQuery({
		...unitQueries.byProperty(propertyId),
		enabled: showUnitSelect && propertyId !== "",
	});

	// One active property: it is the only answer, so it starts chosen. Set
	// without touching the field's meta, so the form stays clean.
	useEffect(() => {
		const only = properties?.length === 1 ? properties[0] : undefined;
		if (only && form.getFieldValue("property_id") === "") {
			form.setFieldValue("property_id", only.id, { dontUpdateMeta: true });
		}
	}, [properties, form]);

	if (unsent !== null) {
		return (
			<ExpenseReceiptsRetry
				unsent={unsent}
				onBusyChange={onBusyChange}
				onDone={onClose}
			/>
		);
	}

	// An edited row keeps its unit while its own property is chosen.
	const { unitsPending, unitOptions } = expenseUnitChoices(
		unitsQuery,
		props.mode === "edit" &&
			props.expense.unit_id !== null &&
			propertyId === props.expense.property_id
			? { id: props.expense.unit_id, unit_number: props.expense.unit_number }
			: null,
	);
	const submitLabel = isEdit
		? "Save changes"
		: repeat
			? "Save recurring expense"
			: "Save expense";

	return (
		// A plain wrapper, not the <form>: the edit body embeds DocumentsSection,
		// whose buttons have no type and would submit an enclosing form. The
		// fields sit in the <form>; the footer's submit names it by id.
		<div>
			<DialogHeader>
				<DialogTitle>{isEdit ? "Edit expense" : "Add expense"}</DialogTitle>
				<DialogDescription className="mb-0">
					{dialogDescription(props)}
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="mt-4 space-y-4">
					{recurringEntry ? (
						<p className="text-sm text-muted-foreground">
							This entry came from a recurring expense. Changes apply to this
							entry only.
						</p>
					) : null}
					{/* noValidate: the browser's own bubbles would pre-empt the inline
					    field messages. */}
					<form
						id={formId}
						noValidate
						className="space-y-4"
						onSubmit={(event) => {
							event.preventDefault();
							event.stopPropagation();
							void form.handleSubmit();
						}}
					>
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<form.AppField name="amount">
								{() => <ExpenseAmountInput />}
							</form.AppField>
							<form.AppField name="expense_date" listeners={clearServerRefusal}>
								{() => (
									<ExpenseDateInput
										label={repeat ? "First date" : "Date"}
										description={
											repeat
												? firstDateHelp(firstDate, lastDate, frequency, today)
												: undefined
										}
									/>
								)}
							</form.AppField>
						</div>
						{showPropertySelect ? (
							<form.AppField
								name="property_id"
								listeners={{
									// UI-10: another property's units are not this one's. Back
									// on the saved property, its saved unit is chosen again.
									onChange: ({ value }) => {
										const saved = form.options.defaultValues;
										form.setFieldValue(
											"unit_id",
											saved !== undefined && value === saved.property_id
												? saved.unit_id
												: null,
										);
									},
								}}
							>
								{() => (
									<ExpensePropertySelect
										properties={properties ?? []}
										isLoading={propertiesQuery.isLoading}
										loadFailed={propertiesQuery.isError}
									/>
								)}
							</form.AppField>
						) : null}
						{showUnitSelect ? (
							<form.AppField name="unit_id">
								{() => (
									<ExpenseUnitSelect
										units={unitOptions}
										disabled={propertyId === ""}
										isLoading={unitsPending}
									/>
								)}
							</form.AppField>
						) : null}
						<form.AppField name="category">
							{() => <ExpenseCategorySelect />}
						</form.AppField>
						<form.AppField name="vendor_name">
							{() => <ExpensePayeeInput />}
						</form.AppField>
						<form.AppField name="description">
							{() => <ExpenseDescriptionInput />}
						</form.AppField>
						{isEdit ? null : repeat ? (
							receipts.length > 0 ? (
								<p className="text-sm text-muted-foreground">
									The receipts you chose won't be saved with a recurring
									expense. Attach them to one of its entries instead.
								</p>
							) : null
						) : (
							<form.Subscribe selector={(state) => state.isSubmitting}>
								{(isSubmitting) => (
									<ExpenseReceiptsPicker
										files={receipts}
										onChange={setReceipts}
										disabled={isSubmitting}
									/>
								)}
							</form.Subscribe>
						)}
						{allowsRepeat ? (
							<form.AppField
								name="repeat"
								listeners={{
									// The date's refusal was about the other mode (a first
									// date, or a one-off date): this one decides afresh.
									onChange: () => {
										if (
											form.getFieldMeta("expense_date")?.errorMap.onServer !==
											undefined
										) {
											form.setFieldMeta("expense_date", withoutServerRefusal);
										}
									},
								}}
							>
								{(field) => (
									<field.SwitchField
										label="Repeat this expense"
										description="Adds an entry on each due date until you stop it."
									/>
								)}
							</form.AppField>
						) : null}
						{allowsRepeat && repeat ? (
							<div className="space-y-4 rounded-lg border border-border p-4">
								<form.AppField name="frequency">
									{() => <ExpenseFrequencySelect />}
								</form.AppField>
								<form.AppField name="end_date">
									{() => <ExpenseLastDateInput />}
								</form.AppField>
							</div>
						) : null}
					</form>
					{props.mode === "edit" ? (
						<>
							<Separator />
							<DocumentsSection
								entityType="expense"
								entityId={props.expense.id}
								defaultCategory="receipt"
								embedded
								title="Receipts"
							/>
						</>
					) : null}
				</div>
			</DialogBody>
			<DialogFooter className="mt-4">
				{/* Deliberately NOT gated on `canSubmit` (record-receipt precedent):
				    submitting an invalid form marks every field touched and shows
				    all of its messages at once. */}
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<>
							<Button
								type="button"
								variant="outline"
								onClick={onClose}
								disabled={isSubmitting}
							>
								{isEdit && !isDirty ? "Close" : "Cancel"}
							</Button>
							<Button type="submit" form={formId} disabled={isSubmitting}>
								{isSubmitting ? (
									<Loader2 aria-hidden="true" className="size-4 animate-spin" />
								) : null}
								{isSubmitting
									? uploading
										? "Uploading receipts..."
										: "Saving..."
									: submitLabel}
							</Button>
						</>
					)}
				</form.Subscribe>
			</DialogFooter>
		</div>
	);
}
