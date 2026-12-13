"use client";

/**
 * GlobalSyncIndicator
 * Shows global mutation sync status in the UI
 *
 * States:
 * - Saved: No pending mutations (Cloud icon; icon only on wider screens too
 *   since the 2026-12-12 dashboard audit, its text sr-only: a constant
 *   "Saved" beside the bell read as a status to act on)
 * - Syncing: Mutations in progress (Spinner + count)
 * - Not saved: a save failed and has not succeeded since (CloudExclamationPoint
 *   icon, its text shown); a later success of that same save clears it, and
 *   sign-in steps, downloads and e-sign actions never set it
 *   (useLastMutationFailed). "Saved" was shown here before.
 *
 * Both states render ONE structure, so React updates it in place:
 * - The tooltip trigger is a `button`, the canonical Radix Tooltip trigger, so
 *   keyboard users reach the tooltip by focus as pointer users do by hover
 *   (WCAG 1.4.13, 2.1.1). Its name is its visible text ("Saved", "Syncing...",
 *   "Syncing (2)"), held in a plain `span`; in compact mode the saved text is sr-only
 *   and still names it.
 *   It has no action of its own. Enter and Space still dismiss the tooltip
 *   focus opened: on a native button either key fires a click, and Radix's
 *   TooltipTrigger closes the tooltip on click. The next focus or hover opens
 *   it again.
 * - The same text is mirrored into a visually hidden `role="status"` live
 *   region beside the trigger, which stays mounted across the state switch,
 *   so "Syncing..." and the return to "Saved" are announced. It cannot sit in
 *   the button: `status` takes no name from its content, so the button's name
 *   was empty in Chrome, and a button's children are presentational, so a
 *   region inside it may not be exposed (66.2-39 fix round 3, F77).
 * - The tooltip text is a `span`: a `p` would take the 16px `@layer base`
 *   paragraph margin and leave a blank band at the foot of the tooltip.
 */

import { Cloud, CloudExclamationPoint, Loader2 } from "lucide-react";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#components/ui/tooltip";
import {
	useLastMutationFailed,
	usePendingMutations,
} from "#hooks/api/use-pending-mutations";
import { cn } from "#lib/utils";

interface GlobalSyncIndicatorProps {
	className?: string;
	/** Show in compact mode (icon only when saved) */
	compact?: boolean;
}

const SAVED_TOOLTIP = "All changes saved to TenantFlow.";
const FAILED_TOOLTIP = "Your last change didn't save. Try it again.";

export function GlobalSyncIndicator({
	className,
	compact = false,
}: GlobalSyncIndicatorProps) {
	const { isPending, count, operations } = usePendingMutations();
	const lastFailed = useLastMutationFailed();
	const failed = !isPending && lastFailed;

	const statusText = isPending
		? `Syncing${count > 1 ? ` (${count})` : "..."}`
		: failed
			? "Not saved"
			: "Saved";
	const tooltipText = isPending
		? operations.length > 0
			? operations.join("\n")
			: "Syncing..."
		: failed
			? FAILED_TOOLTIP
			: SAVED_TOOLTIP;
	const Icon = isPending ? Loader2 : failed ? CloudExclamationPoint : Cloud;

	return (
		<>
			<Tooltip>
				<TooltipTrigger asChild>
					{/* E-04: the name says what the button reports ("Sync status:
					    Saved"), and ends with the visible text (WCAG 2.5.3); an
					    explicit label, since the name algorithm trims an sr-only
					    prefix's trailing space. */}
					<button
						type="button"
						aria-label={`Sync status: ${statusText}`}
						className={cn(
							"flex items-center gap-1.5 rounded-sm",
							isPending
								? "text-primary-text"
								: failed
									? "text-destructive-text"
									: "text-muted-foreground",
							className,
						)}
					>
						<Icon
							className={cn("size-4", isPending && "animate-spin")}
							aria-hidden="true"
						/>
						<span
							className={
								isPending || failed
									? "text-xs"
									: compact
										? "sr-only"
										: "text-xs"
							}
						>
							{statusText}
						</span>
					</button>
				</TooltipTrigger>
				<TooltipContent>
					<span className="whitespace-pre-line">{tooltipText}</span>
				</TooltipContent>
			</Tooltip>
			<span role="status" className="sr-only">
				{statusText}
			</span>
		</>
	);
}
