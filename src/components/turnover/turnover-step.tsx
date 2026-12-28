import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "#lib/utils";

/** One numbered step: its state, a line about it, and what to do next. */
export function TurnoverStep({
	number,
	title,
	done,
	action,
	children,
	details,
}: {
	number: number;
	title: string;
	done: boolean;
	action?: ReactNode;
	children: ReactNode;
	details?: ReactNode;
}) {
	return (
		<li className="rounded-lg border bg-card p-4">
			<div className="flex flex-wrap items-start gap-3">
				<span
					aria-hidden="true"
					className={cn(
						"flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium tabular-nums",
						done && "border-success/40 bg-success/10 text-success-text",
					)}
				>
					{done ? <Check className="size-4" /> : number}
				</span>
				<div className="min-w-0 flex-1 basis-48">
					<h2 className="text-base font-medium">
						{title}
						{done ? <span className="sr-only">, done</span> : null}
					</h2>
					<p className="mb-0 text-sm text-muted-foreground">{children}</p>
				</div>
				{action}
			</div>
			{details}
		</li>
	);
}
