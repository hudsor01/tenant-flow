import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Textarea } from "#components/ui/textarea";
import {
	MOVE_OUT_NOTES_MAX_LENGTH,
	MOVE_OUT_REASON_LABELS,
} from "#lib/constants/status-types";
import { pluralNoun } from "#lib/formatters/count";
import { DateInputWithYearMessage } from "#lib/forms/fields/date-input";

interface MoveOutDialogProps {
	/** The tenant the confirmation names. */
	tenantName: string | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	moveOutDate: string;
	onMoveOutDateChange: (value: string) => void;
	moveOutReason: string;
	onMoveOutReasonChange: (value: string) => void;
	additionalNotes: string;
	onAdditionalNotesChange: (value: string) => void;
	isPending: boolean;
	onSubmit: () => void;
}

export function MoveOutDialog({
	open,
	onOpenChange,
	moveOutDate,
	onMoveOutDateChange,
	moveOutReason,
	onMoveOutReasonChange,
	additionalNotes,
	onAdditionalNotesChange,
	isPending,
	onSubmit,
	tenantName,
}: MoveOutDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>
						{tenantName
							? `Mark ${tenantName} as moved out?`
							: "Mark this tenant as moved out?"}
					</DialogTitle>
					{/* One UPDATE: the status becomes moved_out and the date and
					    reason (`slug` or `slug: notes`) are saved on the tenant,
					    whose page shows them; the tenant lists show the tenant
					    (they hide only 'inactive'), and the leases are untouched. */}
					<DialogDescription className="mb-0">
						This changes the tenant's status to Moved out and saves the date,
						reason and notes on their page. They stay in your tenant list, and
						their leases are kept.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 py-4">
					<Field>
						<FieldLabel htmlFor="moveOutDate">Move Out Date *</FieldLabel>
						<DateInputWithYearMessage
							id="moveOutDate"
							value={moveOutDate}
							onChange={(e) => onMoveOutDateChange(e.target.value)}
							required
						/>
					</Field>

					<Field>
						<FieldLabel htmlFor="moveOutReason">Reason *</FieldLabel>
						<Select value={moveOutReason} onValueChange={onMoveOutReasonChange}>
							<SelectTrigger id="moveOutReason">
								<SelectValue placeholder="Select reason" />
							</SelectTrigger>
							<SelectContent>
								{Object.entries(MOVE_OUT_REASON_LABELS).map(([slug, label]) => (
									<SelectItem key={slug} value={slug}>
										{label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</Field>

					<Field>
						<FieldLabel htmlFor="additionalNotes">
							Additional Notes (Optional)
						</FieldLabel>
						<Textarea
							id="additionalNotes"
							value={additionalNotes}
							onChange={(e) => onAdditionalNotesChange(e.target.value)}
							placeholder="Any additional details..."
							rows={3}
							maxLength={MOVE_OUT_NOTES_MAX_LENGTH}
							aria-describedby="additionalNotesHint"
						/>
						<FieldDescription id="additionalNotesHint" className="text-xs">
							Up to {MOVE_OUT_NOTES_MAX_LENGTH.toLocaleString("en-US")}{" "}
							{pluralNoun(MOVE_OUT_NOTES_MAX_LENGTH, "character")}.
						</FieldDescription>
					</Field>
				</div>

				<DialogFooter>
					<Button
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={isPending}
					>
						Cancel
					</Button>
					<Button
						onClick={onSubmit}
						disabled={isPending || !moveOutDate || !moveOutReason}
					>
						{isPending ? "Processing..." : "Mark as Moved Out"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
