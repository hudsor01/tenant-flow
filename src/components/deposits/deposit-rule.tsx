/**
 * The property's state's deposit return rule on the deposit card (66.6
 * DEP-03): the rule as the statute has it, and a due date only where it can be
 * counted from move-out (66.6-CONTEXT D-11).
 */
import {
	DEPOSIT_RULES_CHECKED_AT,
	type StateDeposit,
} from "#app/resources/security-deposit-reference-card/deposit-data";
import { depositDueDate } from "#lib/deposits/state-deposit-rule";
import { formatDate } from "#lib/formatters/date";
import { cn } from "#lib/utils";

interface DepositRuleProps {
	rule: StateDeposit;
	movedOutOn: string | null;
	isHeld: boolean;
	/** The owner's local day, YYYY-MM-DD. */
	today: string;
}

export function DepositRule({
	rule,
	movedOutOn,
	isHeld,
	today,
}: DepositRuleProps) {
	const dueDate = depositDueDate(rule, movedOutOn);
	const isPast = isHeld && dueDate !== null && dueDate < today;
	return (
		<section
			aria-label={`${rule.state} deposit return rule`}
			className="flex flex-col gap-1 text-sm"
		>
			<p className="mb-0">
				<span className="block text-muted-foreground">
					{rule.state} return deadline
				</span>
				{rule.returnDeadline}
			</p>
			{dueDate ? (
				<p className={cn("mb-0 font-medium", isPast && "text-warning-text")}>
					{isPast ? "Was due by" : "Due by"} {formatDate(dueDate)}, counted from
					move-out
				</p>
			) : (
				<p className="mb-0 text-muted-foreground">
					{rule.daysFromMoveOut === undefined
						? "No date shown: the count here can depend on more than move-out."
						: "Set the move-out day to see the date."}
				</p>
			)}
			{rule.notes ? (
				<p className="mb-0 text-xs wrap-break-word text-muted-foreground">
					{rule.notes}
				</p>
			) : null}
			{rule.interestRequired ? (
				<p className="mb-0 text-xs text-muted-foreground">
					Interest can be owed here. TenantFlow doesn't calculate it.
				</p>
			) : null}
			<p className="mb-0 text-xs wrap-break-word text-muted-foreground">
				{rule.citationUrl ? (
					<a
						href={rule.citationUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="underline"
					>
						{rule.citation}
						<span className="sr-only"> (opens in a new tab)</span>
					</a>
				) : (
					rule.citation
				)}
				. Checked {formatDate(DEPOSIT_RULES_CHECKED_AT)}. Not legal advice:
				confirm the rule before you act.
			</p>
		</section>
	);
}
