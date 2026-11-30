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
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<Select
				value={field.state.value}
				onValueChange={(value) => {
					const option = options.find((candidate) => candidate.value === value);
					if (option) field.handleChange(option.value);
				}}
				disabled={disabled ?? false}
			>
				<SelectTrigger id={fieldId} aria-invalid={isInvalid}>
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
			{description ? <FieldDescription>{description}</FieldDescription> : null}
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}
