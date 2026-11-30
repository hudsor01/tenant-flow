"use client";

import { useFieldContext } from "./form-contexts";

/**
 * The bound field's shown errors and the attributes that mark its control
 * invalid. QA 2026-11-29 F33: the field components showed the message but never
 * set `aria-invalid`, so no control drew its destructive border (the
 * primitives style `aria-invalid`) and assistive tech heard no invalid state.
 * Errors show once the field is touched, as the message always did.
 */
export function useFieldValidity(fieldId: string, hasDescription = false) {
	const field = useFieldContext<unknown>();
	const errors = field.state.meta.isTouched ? field.state.meta.errors : [];
	const invalid = errors.some((error) => error != null);
	const errorId = `${fieldId}-error`;
	const descriptionId = `${fieldId}-description`;
	const describedBy =
		[hasDescription ? descriptionId : null, invalid ? errorId : null]
			.filter(Boolean)
			.join(" ") || undefined;
	return {
		errors,
		invalid,
		errorId,
		descriptionId,
		/** For the control: `aria-invalid` and `aria-describedby`. */
		controlProps: {
			"aria-invalid": invalid || undefined,
			"aria-describedby": describedBy,
		},
	};
}
