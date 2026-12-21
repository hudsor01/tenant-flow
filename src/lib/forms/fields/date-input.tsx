"use client";

/**
 * The app's one date control (fix list P3 UX-12): the browser's own date
 * input, which takes a typed date and opens a picker, on phones too. The
 * bounds hold its year to four digits. `one-date-input.test.ts`
 * keeps every other file off the raw `type="date"`.
 */

import { type ComponentProps, useState } from "react";
import { FieldError } from "#components/ui/field";
import { Input } from "#components/ui/input";
import {
	DATE_YEAR_MESSAGE,
	hasAllowedYear,
	MAX_DATE,
	MIN_DATE,
} from "#lib/validation/date-year";

type DateInputProps = Omit<ComponentProps<typeof Input>, "type" | "value"> & {
	/** `YYYY-MM-DD`, or "" for no date. */
	value: string;
	/**
	 * True while the year is half typed: the browser reports 2, 20 and 202 as
	 * the years 0002, 0020 and 0202 on the way to 2026, so a message waits for
	 * the year, for Enter or for the owner to leave the field.
	 */
	onYearTyping?: (typing: boolean) => void;
};

export function DateInput({
	value,
	onYearTyping,
	onChange,
	onBlur,
	onKeyDown,
	min = MIN_DATE,
	max = MAX_DATE,
	...inputProps
}: DateInputProps) {
	// A saved date outside the range keeps no bounds until it is changed: the
	// browser would refuse to submit a form whose other fields were edited.
	const [initial] = useState(value);
	const bounds =
		value === initial && !hasAllowedYear(value) ? {} : { min, max };
	return (
		<Input
			{...inputProps}
			{...bounds}
			type="date"
			value={value}
			onChange={(event) => {
				onYearTyping?.(event.target.value.startsWith("0"));
				onChange?.(event);
			}}
			onBlur={(event) => {
				onYearTyping?.(false);
				onBlur?.(event);
			}}
			onKeyDown={(event) => {
				if (event.key === "Enter") onYearTyping?.(false);
				onKeyDown?.(event);
			}}
		/>
	);
}

/**
 * `DateInput` with the year message under it, for a form that keeps the date
 * outside TanStack Form or renders its own field. The form still checks
 * `hasAllowedYear` before it saves.
 */
export function DateInputWithYearMessage(
	props: Omit<DateInputProps, "onYearTyping">,
) {
	const [initial] = useState(props.value);
	const [typing, setTyping] = useState(false);
	const refused =
		!typing && props.value !== initial && !hasAllowedYear(props.value);
	return (
		<>
			<DateInput
				{...props}
				aria-invalid={refused || props["aria-invalid"]}
				onYearTyping={setTyping}
			/>
			{refused ? <FieldError>{DATE_YEAR_MESSAGE}</FieldError> : null}
		</>
	);
}
