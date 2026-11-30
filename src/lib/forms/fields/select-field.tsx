"use client";

import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { useFieldValidity } from "../field-validity";
import { useFieldContext } from "../form-contexts";

type SelectFieldProps = {
	label: string;
	options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
	placeholder?: string;
	description?: string;
	id?: string;
	disabled?: boolean;
};

/**
 * Single-select bound to the active TanStack field. `onValueChange` resolves
 * the chosen option from `options` (which constrains the valid values) so the
 * value is forwarded without an `as` cast.
 */
export function SelectField({
	label,
	options,
	placeholder,
	description,
	id,
	disabled,
}: SelectFieldProps) {
	const field = useFieldContext<string>();
	const fieldId = id ?? field.name;
	const { errors, invalid, errorId, descriptionId, controlProps } =
		useFieldValidity(fieldId, Boolean(description));
	return (
		<Field data-invalid={invalid || undefined}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<Select
				value={field.state.value}
				onValueChange={(value) => {
					const option = options.find((candidate) => candidate.value === value);
					if (option) field.handleChange(option.value);
				}}
				disabled={disabled ?? false}
			>
				<SelectTrigger id={fieldId} {...controlProps}>
					<SelectValue placeholder={placeholder} />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem
							key={option.value}
							value={option.value}
							disabled={option.disabled ?? false}
						>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{description ? (
				<FieldDescription id={descriptionId}>{description}</FieldDescription>
			) : null}
			<FieldError id={errorId} errors={errors} />
		</Field>
	);
}
