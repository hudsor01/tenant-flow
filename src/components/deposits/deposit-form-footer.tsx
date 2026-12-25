import { Loader2, type LucideIcon } from "lucide-react";
import { Button } from "#components/ui/button";
import { DialogFooter } from "#components/ui/dialog";

/**
 * Cancel and submit for the deposit forms. Submit is never gated on
 * `canSubmit`: submitting an invalid form is what shows every message.
 */
export function DepositFormFooter({
	icon: Icon,
	label,
	isSubmitting,
	onCancel,
}: {
	icon: LucideIcon;
	label: string;
	isSubmitting: boolean;
	onCancel: () => void;
}) {
	return (
		<DialogFooter>
			<Button
				type="button"
				variant="outline"
				onClick={onCancel}
				disabled={isSubmitting}
			>
				Cancel
			</Button>
			<Button type="submit" disabled={isSubmitting}>
				{isSubmitting ? (
					<Loader2 aria-hidden="true" className="size-4 animate-spin" />
				) : (
					<Icon aria-hidden="true" className="size-4" />
				)}
				{isSubmitting ? "Saving..." : label}
			</Button>
		</DialogFooter>
	);
}
