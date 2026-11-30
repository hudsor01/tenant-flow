"use client";

import type { ComponentProps } from "react";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Textarea } from "#components/ui/textarea";
import { useFieldValidity } from "../field-validity";
import { useFieldContext } from "../form-contexts";

type TextareaFieldProps = Omit<
	ComponentProps<typeof Textarea>,
	"value" | "onChange" | "onBlur" | "name"
> & {
	label: string;
};

/** Multi-line text input bound to the active TanStack field. */
export function TextareaField({
	label,
	id,
	...textareaProps
}: TextareaFieldProps) {
	const field = useFieldContext<string>();
	const fieldId = id ?? field.name;
	const { errors, invalid, errorId, controlProps } = useFieldValidity(
		fieldId,
		false,
	);
	return (
		<Field data-invalid={invalid || undefined}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<Textarea
				id={fieldId}
				name={field.name}
				value={field.state.value}
				onChange={(event) => field.handleChange(event.target.value)}
				onBlur={field.handleBlur}
				{...controlProps}
				{...textareaProps}
			/>
			<FieldError id={errorId} errors={errors} />
		</Field>
	);
}
