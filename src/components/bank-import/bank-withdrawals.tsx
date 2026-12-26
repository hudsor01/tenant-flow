"use client";

/**
 * The withdrawals of the imported files (phase 66.7, BANK-02): each one to
 * review, with the expense it most likely was, and those already reviewed.
 * Nothing is recorded until the owner says so, and either kind can be undone.
 */

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CardLoadState } from "#components/shared/card-load-state";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	bankWithdrawalQueries,
	type MatchWithdrawalInput,
	type ReviewedWithdrawal,
} from "#hooks/api/query-keys/bank-withdrawal-keys";
import {
	useIgnoreWithdrawalMutation,
	useMatchWithdrawalMutation,
	useUndoWithdrawalMutation,
} from "#hooks/api/use-bank-withdrawals";
import type { BankReviewRow } from "#lib/bank-import/review-row";
import {
	type PayeeHistory,
	suggestWithdrawal,
	type WithdrawalSuggestion,
} from "#lib/bank-import/suggest-withdrawal";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import { BankExpenseDialog } from "./bank-expense-dialog";
import { BANK_ROW, BankRowLine, bankRowName } from "./bank-row-line";
import { expenseLabel } from "./match-labels";

function describe(found: WithdrawalSuggestion): string {
	if (found === "several")
		return "More than one expense you recorded fits. Choose which.";
	if (found === "none") return "No match found.";
	if (found.kind === "recorded")
		return `Already recorded: ${expenseLabel(found.expense)}, ${formatDate(found.expense.expenseDate)}.`;
	return `Same as last time: ${expenseLabel(found.last)}.`;
}

const asLastTime = (last: PayeeHistory): MatchWithdrawalInput["expense"] => ({
	property_id: last.propertyId,
	unit_id: last.unitId,
	category: last.category,
	vendor_name: last.payee ?? "",
});

export function BankWithdrawals() {
	const withdrawals = useQuery(bankWithdrawalQueries.list());
	const match = useMatchWithdrawalMutation();
	const ignore = useIgnoreWithdrawalMutation();
	const undo = useUndoWithdrawalMutation();
	const [choosing, setChoosing] = useState<BankReviewRow | null>(null);
	const [undoing, setUndoing] = useState<ReviewedWithdrawal | null>(null);
	const [undoOpen, setUndoOpen] = useState(false);
	const busy = match.isPending || ignore.isPending || undo.isPending;

	if (!withdrawals.data) {
		return (
			<Card>
				<CardHeader>
					<CardTitle>Withdrawals to review</CardTitle>
				</CardHeader>
				<CardContent>
					<CardLoadState
						failed={withdrawals.isError}
						failedMessage="Couldn't load your withdrawals."
						onRetry={() => void withdrawals.refetch()}
						rowClassName="h-16"
						className="space-y-3"
					/>
				</CardContent>
			</Card>
		);
	}
	const { review, reviewTotal, reviewed, choices } = withdrawals.data;
	const sendBack = ({ id }: ReviewedWithdrawal) =>
		undo.mutate({ transactionId: id, leaseIds: [] });
	const chosen = choosing && suggestWithdrawal(choosing, choices);

	return (
		<div className="space-y-6">
			{review.length > 0 ? (
				<Card>
					<CardHeader>
						<CardTitle>Withdrawals to review</CardTitle>
						<CardDescription>
							{reviewTotal > review.length
								? `The newest ${review.length} of ${reviewTotal}. Nothing is recorded until you say so.`
								: "Nothing is recorded until you say so."}
						</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="m-0 list-none divide-y pl-0 [&>li]:mb-0">
							{review.map((withdrawal) => {
								const found = suggestWithdrawal(withdrawal, choices);
								const name = bankRowName(withdrawal);
								const action =
									typeof found === "string"
										? null
										: found.kind === "recorded"
											? { label: "Match", expense: found.expense.id }
											: {
													label: "Record expense",
													expense: asLastTime(found.last),
												};
								return (
									<li key={withdrawal.id} className={BANK_ROW}>
										<BankRowLine row={withdrawal} note={describe(found)} />
										<div className="flex shrink-0 flex-wrap gap-2">
											{action ? (
												<Button
													type="button"
													disabled={busy}
													aria-label={`${action.label}: ${name}`}
													onClick={() =>
														match.mutate(
															{
																withdrawalId: withdrawal.id,
																expense: action.expense,
															},
															// Refused: what it could be has changed since.
															{ onError: () => void withdrawals.refetch() },
														)
													}
												>
													{action.label}
												</Button>
											) : null}
											<Button
												type="button"
												variant="outline"
												disabled={busy}
												aria-label={`Choose: ${name}`}
												onClick={() => setChoosing(withdrawal)}
											>
												Choose
											</Button>
											<Button
												type="button"
												variant="ghost"
												disabled={busy}
												aria-label={`Not an expense: ${name}`}
												onClick={() =>
													ignore.mutate({ transactionId: withdrawal.id })
												}
											>
												Not an expense
											</Button>
										</div>
									</li>
								);
							})}
						</ul>
					</CardContent>
				</Card>
			) : null}
			{reviewed.length > 0 ? (
				<Card>
					<CardHeader>
						<CardTitle>Reviewed withdrawals</CardTitle>
						<CardDescription>
							Undo one to send it back to review.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="m-0 list-none divide-y pl-0 [&>li]:mb-0">
							{reviewed.map((withdrawal) => (
								<li key={withdrawal.id} className={BANK_ROW}>
									<BankRowLine
										row={withdrawal}
										note={
											withdrawal.expense
												? `${expenseLabel(withdrawal.expense)}: ${formatCurrency(withdrawal.expense.amount)}`
												: "Not an expense"
										}
									/>
									<Button
										type="button"
										variant="outline"
										className="shrink-0"
										disabled={busy}
										aria-label={`Undo: ${bankRowName(withdrawal)}`}
										onClick={() => {
											if (withdrawal.expense?.recorded) {
												setUndoing(withdrawal);
												setUndoOpen(true);
											} else sendBack(withdrawal);
										}}
									>
										Undo
									</Button>
								</li>
							))}
						</ul>
					</CardContent>
				</Card>
			) : null}
			{choosing ? (
				<BankExpenseDialog
					withdrawal={choosing}
					expenses={choices.expenses}
					last={
						chosen && typeof chosen !== "string" && chosen.kind === "payee"
							? chosen.last
							: null
					}
					onRefused={() => void withdrawals.refetch()}
					onClose={() => setChoosing(null)}
				/>
			) : null}
			<ConfirmDialog
				open={undoOpen}
				onOpenChange={setUndoOpen}
				title="Undo this match?"
				description="This deletes the expense it recorded and sends the withdrawal back to review."
				confirmText="Undo"
				loading={undo.isPending}
				onConfirm={() => {
					if (undoing) sendBack(undoing);
				}}
			/>
		</div>
	);
}
