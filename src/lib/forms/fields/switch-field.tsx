"use client";

import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { Switch } from "#components/ui/switch";
import { useFieldValidity } from "../field-validity";
import { useFieldContext } from "../form-contexts";

type SwitchFieldProps = {
	label: string;
	description?: string;
	id?: string;
	disabled?: boolean;
};

/** Boolean toggle bound to the active TanStack field (shadcn Switch). */
export function SwitchField({
	label,
	description,
	id,
	disabled,
}: SwitchFieldProps) {
	const field = useFieldContext<boolean>();
	const fieldId = id ?? field.name;
	const { errors, invalid, errorId, descriptionId, controlProps } =
		useFieldValidity(fieldId, Boolean(description));
	return (
		<Field orientation="horizontal" data-invalid={invalid || undefined}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<Switch
				id={fieldId}
				checked={field.state.value}
				onCheckedChange={(checked) => field.handleChange(checked)}
				disabled={disabled ?? false}
				{...controlProps}
			/>
			{description ? (
				<FieldDescription id={descriptionId}>{description}</FieldDescription>
			) : null}
			<FieldError id={errorId} errors={errors} />
		</Field>
	);
}
