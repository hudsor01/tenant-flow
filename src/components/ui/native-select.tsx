/**
 * shadcn new-york-v4 registry item `native-select` (local divergences are
 * recorded in the divergence register).
 *
 * Local divergences:
 * - the select is h-11 (44px), the one control height Input and SelectTrigger
 *   draw (QA 2026-11-28 S-01, D9), where upstream draws h-9 / data-[size=sm]:h-8;
 *   the sm size is not adopted;
 * - focus ring `ring-ring`, opaque, where upstream draws `ring-ring/50` (the
 *   half-alpha ring fails WCAG 1.4.11's 3:1, as on Input);
 * - aria-invalid ring `ring-destructive-text` where upstream draws
 *   `ring-destructive/20`;
 * - a `wrapperClassName` prop for the wrapper, which upstream fixes at
 *   w-fit: a form field's select fills its column with `w-full` there (the
 *   settings Theme select and the property bulk-edit selects, QA 2026-11-28
 *   S-02);
 * - `#` subpath imports and named React imports; NativeSelectOption and
 *   NativeSelectOptGroup are not adopted (callers write plain option elements,
 *   which upstream's parts only tag with a data-slot).
 *
 * The toolbars' status and type filters were hand-styled native selects at
 * 36px with rounded-sm or rounded-lg corners and a `focus:ring-primary/20`
 * ring that read under 3:1; they render through this one control now.
 */
import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { cn } from "#lib/utils";

function NativeSelect({
	className,
	wrapperClassName,
	...props
}: ComponentProps<"select"> & {
	/** Classes for the wrapper (w-fit by default; `w-full` fills a field). */
	wrapperClassName?: string;
}) {
	return (
		<div
			className={cn(
				"group/native-select relative w-fit has-[select:disabled]:opacity-50",
				wrapperClassName,
			)}
			data-slot="native-select-wrapper"
		>
			<select
				data-slot="native-select"
				className={cn(
					"border-input placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 dark:hover:bg-input/50 h-11 w-full min-w-0 appearance-none rounded-md border bg-transparent px-3 py-2 pr-9 text-sm shadow-xs transition-[color,box-shadow] outline-none disabled:pointer-events-none disabled:cursor-not-allowed",
					"focus-visible:border-ring focus-visible:ring-ring focus-visible:ring-[3px]",
					"aria-invalid:ring-destructive-text aria-invalid:border-destructive",
					className,
				)}
				{...props}
			/>
			<ChevronDownIcon
				className="text-muted-foreground pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 opacity-50 select-none"
				aria-hidden="true"
				data-slot="native-select-icon"
			/>
		</div>
	);
}

export { NativeSelect };
