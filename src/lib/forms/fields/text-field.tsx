"use client";

import type { ComponentProps } from "react";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { useFieldValidity } from "../field-validity";
import { useFieldContext } from "../form-contexts";

type TextFieldProps = Omit<
	ComponentProps<typeof Input>,
	"value" | "onChange" | "onBlur" | "name"
> & {
	label: string;
};

/**
 * Text input bound to the active TanStack field. Mirrors the plain
 * `Input` + `Label` + error pattern the hand-rolled form sections used.
 */
export function TextField({ label, id, ...inputProps }: TextFieldProps) {
	const field = useFieldContext<string>();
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
				value={field.state.value}
				onChange={(event) => field.handleChange(event.target.value)}
				onBlur={field.handleBlur}
				{...controlProps}
				{...inputProps}
			/>
			<FieldError id={errorId} errors={errors} />
		</Field>
	);
}
