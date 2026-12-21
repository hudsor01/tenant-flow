"use client";

import { type ComponentProps, useState } from "react";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { useFieldContext } from "../form-contexts";
import { DateInput } from "./date-input";

type DateFieldProps = Omit<
	ComponentProps<typeof DateInput>,
	"value" | "onChange" | "onBlur" | "name" | "onYearTyping"
> & {
	label: string;
	description?: string;
};

/** The app's date control bound to the active TanStack field (string value). */
export function DateField({
	label,
	description,
	id,
	...inputProps
}: DateFieldProps) {
	const field = useFieldContext<string>();
	const [typing, setTyping] = useState(false);
	const fieldId = id ?? field.name;
	const isInvalid =
		!typing && field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<DateInput
				id={fieldId}
				name={field.name}
				value={field.state.value}
				onChange={(event) => field.handleChange(event.target.value)}
				onBlur={field.handleBlur}
				onYearTyping={setTyping}
				aria-invalid={isInvalid}
				{...inputProps}
			/>
			{description ? <FieldDescription>{description}</FieldDescription> : null}
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}
