"use client";

import { useRef, useState } from "react";
import {
	Combobox,
	ComboboxAnchor,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxTrigger,
} from "#components/ui/combobox";

/**
 * An item's value is its record's id behind a NUL, a character no keyboard
 * types. Dice UI scores a value equal to, or starting with, the typed text
 * before it runs `onFilter`: with bare uuids, typing "a" or "1" listed every
 * record whose id started with it. Nothing typed starts with NUL, so every
 * match goes through `onFilter`, which reads the label.
 */
const VALUE_PREFIX = "\u0000";

const toValue = (id: string) => `${VALUE_PREFIX}${id}`;
const toId = (value: string) =>
	value.startsWith(VALUE_PREFIX) ? value.slice(VALUE_PREFIX.length) : null;

/** Case- and accent-blind, as Dice UI's own substring filter matches. */
const fold = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLocaleLowerCase();

interface SelectionComboboxProps<T extends { id: string }> {
	options: readonly T[];
	label: (option: T) => string;
	selectedId: string | undefined;
	onSelect: (id: string) => void;
	inputId: string;
	labelId: string;
	placeholder: string;
	triggerLabel: string;
	emptyText: string;
	invalid: boolean;
	autoFocus?: boolean;
	openOnFocus?: boolean;
}

/**
 * The lease wizard's searchable picker, chosen by id (dashboard audit
 * 2026-12-12 B5). Its items' values were their labels, mapped back to the
 * first record with that label: two units both named "Unit A" ("A" and
 * "Unit A"), or several with no number, put the lease on the first of them
 * whichever was clicked. Each item's value is now its id and its label is
 * what it shows. The input's text is the chosen label: Dice UI would fill it
 * from the value, so the picker holds the text and turns a value Dice UI
 * writes there (a seeded choice's, on blur or Escape) into its label.
 * Mounted once its options load, so a seeded choice's label is known on its
 * first render.
 */
export function SelectionCombobox<T extends { id: string }>({
	options,
	label,
	selectedId,
	onSelect,
	inputId,
	labelId,
	placeholder,
	triggerLabel,
	emptyText,
	invalid,
	autoFocus = false,
	openOnFocus = false,
}: SelectionComboboxProps<T>) {
	const labelOf = (value: string): string | undefined => {
		const id = toId(value);
		const option = id === null ? undefined : options.find((o) => o.id === id);
		return option ? label(option) : undefined;
	};
	const seeded = options.find((option) => option.id === selectedId);
	const [inputText, setInputText] = useState(() =>
		seeded ? label(seeded) : "",
	);
	const chosenText = seeded ? label(seeded) : "";
	// The primitive learns a choice's text only when it is picked from the
	// list. Leaving the field, Escape and Enter on a choice the picker started
	// with therefore wrote "" over its label, and the field looked unchosen
	// while the id was still set. Only typing may empty the field.
	const typing = useRef(false);

	return (
		<Combobox
			{...(seeded ? { defaultValue: toValue(seeded.id) } : {})}
			inputValue={inputText}
			onInputValueChange={(text) => {
				const typed = typing.current;
				typing.current = false;
				setInputText(
					text === "" && !typed ? chosenText : (labelOf(text) ?? text),
				);
			}}
			onFilter={(values, typed) => {
				const search = fold(typed.trim());
				return values.filter((value) =>
					fold(labelOf(value) ?? "").includes(search),
				);
			}}
			onValueChange={(value) => {
				const id = toId(value);
				if (id !== null && options.some((option) => option.id === id)) {
					onSelect(id);
				}
			}}
			openOnFocus={openOnFocus}
		>
			<ComboboxAnchor>
				<ComboboxInput
					id={inputId}
					aria-labelledby={labelId}
					aria-invalid={invalid}
					placeholder={placeholder}
					autoFocus={autoFocus}
					onChange={() => {
						typing.current = true;
					}}
					onBlur={() => setInputText(chosenText)}
				/>
				<ComboboxTrigger aria-label={triggerLabel} />
			</ComboboxAnchor>
			{/* As wide as the field, a long option wrapping inside it: the
			    primitive's `w-max` grew to the longest label (a property's
			    name and street address) and spilled over the sidebar
			    (dashboard visual QA 2026-12-13). */}
			<ComboboxContent
				aria-labelledby={labelId}
				className="w-(--dice-anchor-width)"
			>
				<ComboboxEmpty>{emptyText}</ComboboxEmpty>
				{options.map((option) => (
					<ComboboxItem
						key={option.id}
						value={toValue(option.id)}
						label={label(option)}
					>
						{label(option)}
					</ComboboxItem>
				))}
			</ComboboxContent>
		</Combobox>
	);
}
