"use client";

import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "#components/ui/input-group";
import { useFieldValidity } from "../field-validity";
import { useFieldContext } from "../form-contexts";

type IconInputFieldProps = Omit<
	ComponentProps<typeof InputGroupInput>,
	"value" | "onChange" | "onBlur" | "name"
> & {
	label: string;
	icon: LucideIcon;
	description?: string;
};

/**
 * Text input with a leading icon (InputGroup) bound to the active field —
 * the pattern the owner-subscribe form hand-rolled for first/last/email/password.
 */
export function IconInputField({
	label,
	icon: Icon,
	description,
	id,
	...inputProps
}: IconInputFieldProps) {
	const field = useFieldContext<string>();
	const fieldId = id ?? field.name;
	const { errors, invalid, errorId, descriptionId, controlProps } =
		useFieldValidity(fieldId, Boolean(description));
	return (
		<Field data-invalid={invalid || undefined}>
			<FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
			<InputGroup>
				<InputGroupAddon align="inline-start">
					<Icon />
				</InputGroupAddon>
				<InputGroupInput
					id={fieldId}
					name={field.name}
					value={field.state.value}
					onChange={(event) => field.handleChange(event.target.value)}
					onBlur={field.handleBlur}
					{...controlProps}
					{...inputProps}
				/>
			</InputGroup>
			{description ? (
				<FieldDescription id={descriptionId}>{description}</FieldDescription>
			) : null}
			<FieldError id={errorId} errors={errors} />
		</Field>
	);
}
