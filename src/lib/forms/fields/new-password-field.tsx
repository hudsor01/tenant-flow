"use client";

import { Check, Circle, Eye, EyeOff, Lock } from "lucide-react";
import { useState } from "react";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "#components/ui/input-group";
import { cn } from "#lib/utils";
import { PASSWORD_HINT, PASSWORD_RULES } from "#lib/validation/auth";
import { useFieldContext } from "../form-contexts";

interface NewPasswordFieldProps {
	label: string;
	placeholder?: string;
	disabled?: boolean;
}

/**
 * A new account's password, bound to the active field: a button that shows
 * what was typed, and the password rule as a list that ticks off while the
 * visitor types, so a mistake is visible before they submit.
 */
export function NewPasswordField({
	label,
	placeholder,
	disabled,
}: NewPasswordFieldProps) {
	const field = useFieldContext<string>();
	const [shown, setShown] = useState(false);
	const hintId = `${field.name}-hint`;
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	const allMet = PASSWORD_RULES.every((rule) => rule.test(field.state.value));
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={field.name}>{label}</FieldLabel>
			<InputGroup>
				<InputGroupAddon align="inline-start">
					<Lock />
				</InputGroupAddon>
				<InputGroupInput
					id={field.name}
					name={field.name}
					type={shown ? "text" : "password"}
					autoComplete="new-password"
					autoCapitalize="none"
					autoCorrect="off"
					spellCheck={false}
					placeholder={placeholder}
					disabled={disabled}
					value={field.state.value}
					onChange={(event) => field.handleChange(event.target.value)}
					onBlur={field.handleBlur}
					aria-invalid={isInvalid}
					aria-describedby={hintId}
				/>
				<InputGroupAddon align="inline-end">
					<button
						type="button"
						className="text-muted-foreground transition-colors hover:text-foreground"
						aria-label={shown ? "Hide password" : "Show password"}
						disabled={disabled}
						onClick={() => setShown(!shown)}
					>
						{shown ? <EyeOff /> : <Eye />}
					</button>
				</InputGroupAddon>
			</InputGroup>
			{/* Wrapped: Field stretches its own sr-only children to their full
			    width, which would let the dialog scroll sideways. */}
			<div>
				<p id={hintId} className="sr-only">
					{PASSWORD_HINT}
				</p>
				<ul
					aria-label="Password rules"
					className="mt-0 mb-0 grid grid-cols-2 gap-x-4 gap-y-1 pl-0 text-sm [&>li]:mb-0"
				>
					{PASSWORD_RULES.map((rule) => {
						const met = rule.test(field.state.value);
						return (
							<li
								key={rule.label}
								className={cn(
									"flex items-center gap-2",
									met ? "text-success-text" : "text-muted-foreground",
								)}
							>
								{met ? (
									<Check className="size-4 shrink-0" aria-hidden="true" />
								) : (
									<Circle className="size-4 shrink-0" aria-hidden="true" />
								)}
								{rule.label}
								{met ? <span className="sr-only">, done</span> : null}
							</li>
						);
					})}
				</ul>
			</div>
			{isInvalid && !allMet && (
				<FieldError>
					Your password still needs what is not ticked above.
				</FieldError>
			)}
		</Field>
	);
}
