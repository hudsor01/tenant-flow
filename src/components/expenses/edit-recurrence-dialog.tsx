"use client";

/**
 * Edit recurring expense (66.4 UI-15, UI-SPEC S4): the rule's editable
 * columns and nothing else. The column grant (C-8) lets the owner change the
 * amount, category, unit, payee, description and last date; how often the
 * rule repeats and its first date are fixed, so the dialog states them as
 * text and says how to change them (stop the rule and add a new one).
 *
 * The fields are the expense dialog's own blocks (expense-form-fields.tsx),
 * mounted in this form's `form.AppField`s, so both dialogs share their
 * labels, placeholders and limits. The save goes through
 * useUpdateExpenseRecurrenceMutation, whose callbacks raise the one toast
 * message; the dialog closes on success.
 *
 * The form state lives in EditRecurrenceForm, inside DialogContent: Radix
 * unmounts it on close, so each opening starts from the rule's values.
 */

import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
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
import { expensePropertyName } from "#hooks/api/query-keys/expense-mappers";
import type { ExpenseRecurrenceRow } from "#hooks/api/query-keys/expense-recurrence-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { useUpdateExpenseRecurrenceMutation } from "#hooks/api/use-expense-mutations";
import { formatDate } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	type ExpenseRecurrenceUpdateValues,
	makeExpenseRecurrenceUpdateFormSchema,
} from "#lib/validation/expenses";
import {
	ExpenseAmountInput,
	ExpenseCategorySelect,
	ExpenseDescriptionInput,
	ExpenseLastDateInput,
	ExpensePayeeInput,
	ExpenseUnitSelect,
} from "./expense-form-fields";
import { EXPENSE_FREQUENCY_LABELS } from "./expense-frequency-options";

const logger = createLogger({ component: "EditRecurrenceDialog" });

/**
 * "Maple Court. Repeats monthly from Jan 31, 2026." The frequency is its
 * label (EXPENSE_FREQUENCY_LABELS) in lower case, mid-sentence; the property
 * is named as every expense surface names it (expensePropertyName).
 */
function ruleDescription(rule: ExpenseRecurrenceRow): string {
	const frequency = EXPENSE_FREQUENCY_LABELS[rule.frequency].toLowerCase();
	const repeats = `Repeats ${frequency} from ${formatDate(rule.start_date)}.`;
	const property = expensePropertyName(rule);
	return property ? `${property}. ${repeats}` : repeats;
}

function defaultValues(
	rule: ExpenseRecurrenceRow,
): ExpenseRecurrenceUpdateValues {
	return {
		amount: rule.amount.toFixed(2),
		category: rule.category,
		unit_id: rule.unit_id,
		vendor_name: rule.vendor_name ?? "",
		description: rule.description ?? "",
		end_date: rule.end_date ?? "",
	};
}

export function EditRecurrenceDialog({
	rule,
	open,
	onOpenChange,
}: {
	rule: ExpenseRecurrenceRow;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<EditRecurrenceForm rule={rule} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function EditRecurrenceForm({
	rule,
	onClose,
}: {
	rule: ExpenseRecurrenceRow;
	onClose: () => void;
}) {
	const updateRule = useUpdateExpenseRecurrenceMutation();
	const schema = makeExpenseRecurrenceUpdateFormSchema(rule);
	const form = useAppForm({
		defaultValues: defaultValues(rule),
		// onChange ONLY (the expense dialog's reasoning): the Selects set values
		// without blurring, and TanStack's `handleSubmit` returns early on a
		// stale `canSubmit` before it revalidates.
		validators: { onChange: schema },
		// The validator is the form's one check (`handleSubmit` reaches here
		// only once it passes); the mutation's `parseInput` is the write
		// boundary, and a value it refuses throws into the catch (logged, and
		// the hook's toast), never a silent return (66.4-22 review cycle 4).
		onSubmit: async ({ value }) => {
			const { amount, category, unit_id, vendor_name, description, end_date } =
				value;
			try {
				// The six editable columns (C-8) and the rule's id, nothing else.
				await updateRule.mutateAsync({
					id: rule.id,
					amount,
					category,
					unit_id,
					vendor_name,
					description,
					end_date,
				});
				onClose();
			} catch (error) {
				// The mutation raised its one sanitized toast message; only log
				// here. The dialog stays open with the owner's values.
				logger.error("Update recurring expense failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const unitsQuery = useQuery(unitQueries.byProperty(rule.property_id));
	const units = unitsQuery.data ?? [];
	// The rule's unit may since have left the property's active units; keep it
	// selectable so the form still shows it.
	const unitOptions =
		rule.unit_id !== null && !units.some((unit) => unit.id === rule.unit_id)
			? [...units, { id: rule.unit_id, unit_number: rule.unit_number }]
			: units;

	return (
		<form
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<DialogHeader>
				<DialogTitle>Edit recurring expense</DialogTitle>
				<DialogDescription className="mb-0">
					{ruleDescription(rule)}
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="mt-4 space-y-4">
					<form.AppField name="amount">
						{() => <ExpenseAmountInput />}
					</form.AppField>
					<form.AppField name="category">
						{() => <ExpenseCategorySelect />}
					</form.AppField>
					<form.AppField name="unit_id">
						{() => (
							<ExpenseUnitSelect
								units={unitOptions}
								disabled={false}
								isLoading={unitsQuery.isLoading}
							/>
						)}
					</form.AppField>
					<form.AppField name="vendor_name">
						{() => <ExpensePayeeInput />}
					</form.AppField>
					<form.AppField name="description">
						{() => <ExpenseDescriptionInput />}
					</form.AppField>
					<form.AppField name="end_date">
						{() => <ExpenseLastDateInput />}
					</form.AppField>
					{/* A div, not a <p>: the last child of a space-y stack, where the
					    base paragraph margin would add space above the footer. */}
					<div className="text-xs text-muted-foreground">
						Changes apply to entries added from now on; entries already added
						keep their details. To change how often it repeats or its first
						date, stop it and add a new recurring expense.
					</div>
				</div>
			</DialogBody>
			<DialogFooter className="mt-4">
				{/* Deliberately NOT gated on `canSubmit` (record-receipt precedent):
				    submitting an invalid form shows every field's message. */}
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<>
							<Button
								type="button"
								variant="outline"
								onClick={onClose}
								disabled={isSubmitting}
							>
								Cancel
							</Button>
							<Button type="submit" disabled={isSubmitting}>
								{isSubmitting ? (
									<Loader2 aria-hidden="true" className="size-4 animate-spin" />
								) : null}
								{isSubmitting ? "Saving..." : "Save changes"}
							</Button>
						</>
					)}
				</form.Subscribe>
			</DialogFooter>
		</form>
	);
}
