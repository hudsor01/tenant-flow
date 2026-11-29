"use client";

import { Check, CheckIcon, ChevronDown, X } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "#components/ui/popover";
import { cn } from "#lib/utils";

export interface MultiSelectOption<T extends string> {
	value: T;
	label: string;
}

export interface MultiSelectChipsProps<T extends string> {
	options: ReadonlyArray<MultiSelectOption<T>>;
	value: ReadonlyArray<T>;
	onChange: (next: T[]) => void;
	placeholder?: string;
	"aria-label"?: string;
	className?: string;
	/** Disables the trigger and the clear-x button. Used while option list is loading. */
	disabled?: boolean;
}

/**
 * Minimal multi-select control: button trigger summarizes selection,
 * popover lists every option with a checkbox. Toggling a checkbox adds
 * or removes that value from the array. Used by the documents vault for
 * the multi-select category filter (Phase 63).
 *
 * Generic over the value type — `T extends string` lets callers narrow
 * to their own slug type even when the underlying alias is `string`
 * (e.g. `DocumentCategory` post-Phase-65 is a structural alias for
 * `string`, but `MultiSelectChips<DocumentCategory>` still propagates
 * `T` through `value`/`onChange` so swapping in a different slug type
 * later catches mismatches at the call site).
 */
export function MultiSelectChips<T extends string>({
	options,
	value,
	onChange,
	placeholder = "Any",
	"aria-label": ariaLabel,
	className,
	disabled = false,
}: MultiSelectChipsProps<T>) {
	const [open, setOpen] = useState(false);
	const selected = new Set(value);

	const summary = (() => {
		if (selected.size === 0) return placeholder;
		if (selected.size === 1) {
			const only = options.find((o) => o.value === [...selected][0]);
			return only?.label ?? placeholder;
		}
		return `${selected.size} selected`;
	})();

	function toggle(v: T) {
		if (selected.has(v)) {
			onChange([...selected].filter((x) => x !== v) as T[]);
		} else {
			onChange([...selected, v] as T[]);
		}
	}

	return (
		<div className={cn("flex items-center gap-1", className)}>
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<Button
						variant="outline"
						size="sm"
						className={cn(
							"flex-1 justify-between font-normal",
							selected.size === 0 && "text-muted-foreground",
						)}
						// The name starts with the summary the trigger shows, then says what
						// it filters (WCAG 2.5.3 label in name).
						aria-label={ariaLabel ? `${summary} (${ariaLabel})` : undefined}
						disabled={disabled}
					>
						<span className="truncate">{summary}</span>
						<ChevronDown
							className="ml-2 size-4 shrink-0 opacity-50"
							aria-hidden="true"
						/>
					</Button>
				</PopoverTrigger>
				<PopoverContent className="w-56 p-1" align="start">
					{/* The options are the listbox's own children, and the listbox is
					    named: a list's items between them failed axe's
					    aria-required-children, aria-required-parent and listitem, and
					    the unnamed listbox aria-input-field-name (66.2-39 fix round 4,
					    Part 8h). */}
					<div
						role="listbox"
						aria-multiselectable="true"
						aria-label={ariaLabel ?? placeholder}
						className="flex flex-col gap-0.5"
					>
						{options.map((opt) => {
							const checked = selected.has(opt.value);
							return (
								<button
									key={opt.value}
									type="button"
									role="option"
									aria-selected={checked}
									onClick={() => toggle(opt.value)}
									className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted focus:bg-muted focus:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
								>
									{/* The checkbox's look, not a checkbox: Radix's renders a
										    <button>, and this row is already the control. */}
									<span
										aria-hidden="true"
										data-state={checked ? "checked" : "unchecked"}
										className="flex-center size-4 shrink-0 rounded-sm border border-input shadow-xs transition-shadow dark:bg-input/30 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:data-[state=checked]:bg-primary"
									>
										{checked && <CheckIcon className="size-3.5" />}
									</span>
									<span className="flex-1 text-left">{opt.label}</span>
									{checked && (
										<Check className="size-4 text-primary" aria-hidden="true" />
									)}
								</button>
							);
						})}
					</div>
					{/* Footer affordances — popover auto-closes on outside click,
					    but explicit "Clear" + "Done" make the multi-select pattern
					    discoverable for keyboard users and screen readers. */}
					<div className="flex items-center justify-between gap-2 border-t border-border px-1 pt-1 mt-1">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 px-2 text-xs"
							onClick={() => onChange([])}
							disabled={disabled || selected.size === 0}
						>
							Clear
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-7 px-2 text-xs"
							onClick={() => setOpen(false)}
							disabled={disabled}
						>
							Done
						</Button>
					</div>
				</PopoverContent>
			</Popover>
			{selected.size > 0 && (
				<Button
					variant="ghost"
					size="sm"
					className="size-9 p-0"
					onClick={() => onChange([])}
					aria-label="Clear selection"
					disabled={disabled}
				>
					<X className="size-4" aria-hidden="true" />
				</Button>
			)}
		</div>
	);
}
