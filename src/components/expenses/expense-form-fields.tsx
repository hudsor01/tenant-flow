"use client";

/**
 * The expense form's fields (66.4 UI-08 order, UI-SPEC S2 copy), shared by
 * the expense dialog and the recurring expense edit dialog (S4).
 *
 * Each block binds to the active TanStack field through `useFieldContext`,
 * so a form mounts it inside `form.AppField` (as the ledger dialogs mount
 * LedgerDateField): two forms of different shapes share one set of labels,
 * placeholders and limits, and neither duplicates the other's markup.
 * Required fields carry no mark; optional ones say "(optional)" (UI-09).
 */

import type { AnyFieldApi, AnyFieldLikeMetaBase } from "@tanstack/react-form";
import { DollarSign } from "lucide-react";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { DateField } from "#lib/forms/fields/date-field";
import { IconInputField } from "#lib/forms/fields/icon-input-field";
import { SelectField } from "#lib/forms/fields/select-field";
import { TextField } from "#lib/forms/fields/text-field";
import { TextareaField } from "#lib/forms/fields/textarea-field";
import { useFieldContext } from "#lib/forms/form-contexts";
import type { Unit } from "#types/core";
import { EXPENSE_CATEGORY_OPTIONS } from "./expense-category-options";
import { EXPENSE_FREQUENCY_OPTIONS } from "./expense-frequency-options";

/**
 * The Unit Select's "no unit" option (UI-10). Radix Select cannot hold "",
 * so the option carries this value and the field holds null.
 */
const WHOLE_PROPERTY = "whole_property";

const LOADING_PLACEHOLDER = "Loading…";

/** Amount in dollars and cents; the primary field, so it takes focus. */
export function ExpenseAmountInput() {
	return (
		<IconInputField
			label="Amount"
			icon={DollarSign}
			type="number"
			inputMode="decimal"
			min="0.01"
			step="0.01"
			placeholder="0.00"
			// Primary field of a deliberately opened dialog (CLAUDE.md forms
			// convention: autoFocus the primary input; UI-08).
			autoFocus
		/>
	);
}

/** The expense's day ("Date", or "First date" for a recurring expense). */
export function ExpenseDateInput({
	label,
	description,
}: {
	label: string;
	description?: string | undefined;
}) {
	return description ? (
		<DateField label={label} description={description} />
	) : (
		<DateField label={label} />
	);
}

/**
 * The property the expense is for: the owner's active properties. A failed
 * load says so under the control; submitting still runs the schema, which
 * holds the form until a property is chosen.
 */
export function ExpensePropertySelect({
	properties,
	isLoading,
	loadFailed,
}: {
	properties: ReadonlyArray<{ id: string; name: string }>;
	isLoading: boolean;
	loadFailed: boolean;
}) {
	const field = useFieldContext<string>();
	const fieldId = field.name;
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={fieldId}>Property</FieldLabel>
			<Select
				value={field.state.value}
				onValueChange={(value) => {
					const property = properties.find((option) => option.id === value);
					if (property) field.handleChange(property.id);
				}}
				disabled={isLoading}
			>
				<SelectTrigger id={fieldId} aria-invalid={isInvalid}>
					<SelectValue
						placeholder={isLoading ? LOADING_PLACEHOLDER : "Choose a property"}
					/>
				</SelectTrigger>
				<SelectContent>
					{properties.map((property) => (
						<SelectItem key={property.id} value={property.id}>
							{property.name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{loadFailed ? (
				<FieldError>Couldn't load your properties.</FieldError>
			) : null}
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}

type UnitOption = Pick<Unit, "id" | "unit_number">;

/**
 * The unit choices for a property, from its `unitQueries.byProperty` query.
 * Keyed by the property, and the app keeps previous data: until this
 * property's units load, the list is the last property's, so it offers none
 * (a unit of another property would be refused on save). `kept` is the unit
 * the record already names, which may since have left the property's active
 * units: it stays selectable so the form still shows it.
 */
export function expenseUnitChoices(
	unitsQuery: {
		data: ReadonlyArray<UnitOption> | undefined;
		isLoading: boolean;
		isPlaceholderData: boolean;
	},
	kept: UnitOption | null,
): { unitsPending: boolean; unitOptions: ReadonlyArray<UnitOption> } {
	const unitsPending = unitsQuery.isLoading || unitsQuery.isPlaceholderData;
	const units = unitsPending ? [] : (unitsQuery.data ?? []);
	const unitOptions =
		kept !== null && !units.some((unit) => unit.id === kept.id)
			? [...units, kept]
			: units;
	return { unitsPending, unitOptions };
}

/**
 * Shows a refusal the server gave on a field, touched so it renders, until
 * the field next changes (`clearServerRefusal`). Pass to `setFieldMeta`.
 */
export function withServerRefusal(message: string) {
	return (meta: AnyFieldLikeMetaBase): AnyFieldLikeMetaBase => ({
		...meta,
		isTouched: true,
		errorMap: { ...meta.errorMap, onServer: message },
	});
}

/**
 * Drops a refusal `withServerRefusal` put on a field. While one is there,
 * TanStack's handleSubmit stops before onSubmit, so Save does nothing.
 */
export function withoutServerRefusal(
	meta: AnyFieldLikeMetaBase,
): AnyFieldLikeMetaBase {
	return { ...meta, errorMap: { ...meta.errorMap, onServer: undefined } };
}

/**
 * Field listeners for a field `withServerRefusal` writes to: the refusal is
 * about the old value, so a new one clears it.
 */
export const clearServerRefusal = {
	onChange: ({ fieldApi }: { fieldApi: AnyFieldApi }) => {
		if (fieldApi.state.meta.errorMap.onServer === undefined) return;
		fieldApi.setMeta(withoutServerRefusal);
	},
};

/**
 * The unit, or Whole property (null). Disabled until there is a property to
 * list units for.
 */
export function ExpenseUnitSelect({
	units,
	disabled,
	isLoading,
}: {
	units: ReadonlyArray<Pick<Unit, "id" | "unit_number">>;
	disabled: boolean;
	isLoading: boolean;
}) {
	const field = useFieldContext<string | null>();
	const fieldId = field.name;
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	const options = [
		{ value: WHOLE_PROPERTY, label: "Whole property" },
		...units.map((unit) => ({
			value: unit.id,
			label: formatUnitLabel(unit.unit_number) ?? "Unnamed unit",
		})),
	];
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={fieldId}>Unit</FieldLabel>
			<Select
				value={field.state.value ?? WHOLE_PROPERTY}
				onValueChange={(value) => {
					const option = options.find((candidate) => candidate.value === value);
					if (!option) return;
					field.handleChange(
						option.value === WHOLE_PROPERTY ? null : option.value,
					);
				}}
				disabled={disabled || isLoading}
			>
				<SelectTrigger id={fieldId} aria-invalid={isInvalid}>
					<SelectValue
						placeholder={isLoading ? LOADING_PLACEHOLDER : "Whole property"}
					/>
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}

/** The category, alphabetical with Other last (UI-11). */
export function ExpenseCategorySelect() {
	return (
		<SelectField
			label="Category"
			placeholder="Choose a category"
			options={EXPENSE_CATEGORY_OPTIONS}
		/>
	);
}

/** Who was paid; free text, prefilled with the vendor on a repair. */
export function ExpensePayeeInput() {
	return (
		<TextField
			label="Payee (optional)"
			placeholder="Who you paid, like ABC Plumbing or Chase"
			maxLength={100}
		/>
	);
}

/** What the cost was for. */
export function ExpenseDescriptionInput() {
	return (
		<TextareaField
			label="Description (optional)"
			placeholder="What it was for"
			rows={2}
			maxLength={500}
		/>
	);
}

/** How often a recurring expense repeats. */
export function ExpenseFrequencySelect() {
	return <SelectField label="Repeats" options={EXPENSE_FREQUENCY_OPTIONS} />;
}

/** A recurring expense's last date; empty repeats until stopped. */
export function ExpenseLastDateInput() {
	return <DateField label="Last date (optional)" />;
}
