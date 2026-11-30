"use client";

import type { ComponentProps } from "react";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { Input } from "#components/ui/input";
import { useFieldContext } from "../form-contexts";

type DateFieldProps = Omit<
	ComponentProps<typeof Input>,
	"value" | "onChange" | "onBlur" | "name" | "type"
> & {
	label: string;
	description?: string;
};

/** `<input type="date">` bound to the active TanStack field (string value). */
export function DateField({
	label,
	description,
	id,
	...inputProps
}: DateFieldProps) {
	const field = useFieldContext<string>();
	const fieldId = id ?? field.name;
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<Input
				id={fieldId}
				name={field.name}
				type="date"
				value={field.state.value}
				onChange={(event) => field.handleChange(event.target.value)}
				onBlur={field.handleBlur}
				aria-invalid={isInvalid}
				{...inputProps}
			/>
			{description ? <FieldDescription>{description}</FieldDescription> : null}
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}
