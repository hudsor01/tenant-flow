"use client";

import type { ComponentProps } from "react";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { useFieldValidity } from "../field-validity";
import { useFieldContext } from "../form-contexts";

type NumberFieldProps = Omit<
	ComponentProps<typeof Input>,
	"value" | "onChange" | "onBlur" | "name" | "type"
> & {
	label: string;
};

/**
 * Numeric input for a nullable number field. Empty input maps to `null`
 * (not `NaN`) — the coercion the property acquisition-cost field hand-rolled.
 */
export function NumberField({ label, id, ...inputProps }: NumberFieldProps) {
	const field = useFieldContext<number | null>();
	const fieldId = id ?? field.name;
	const { errors, invalid, errorId, controlProps } = useFieldValidity(
		fieldId,
		false,
	);
	return (
		<Field data-invalid={invalid || undefined}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<Input
				id={fieldId}
				name={field.name}
				type="number"
				value={field.state.value ?? ""}
				onChange={(event) => {
					const raw = event.target.value;
					// `<input type="number">` sanitizes invalid/partial input to "",
					// so parseFloat only sees "" or a valid float; guard NaN anyway so
					// the field never holds NaN if the input type ever changes.
					const parsed = Number.parseFloat(raw);
					field.handleChange(
						raw === "" || Number.isNaN(parsed) ? null : parsed,
					);
				}}
				onBlur={field.handleBlur}
				{...controlProps}
				{...inputProps}
			/>
			<FieldError id={errorId} errors={errors} />
		</Field>
	);
}
