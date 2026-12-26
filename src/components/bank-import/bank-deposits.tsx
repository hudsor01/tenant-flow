"use client";

/**
 * The deposits of the imported files (phase 66.7, BANK-02): each one to
 * review, with what it most likely paid, and those already reviewed. Nothing
 * is recorded until the owner says so, and either kind can be undone.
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
	bankDepositQueries,
	type ReviewedDeposit,
} from "#hooks/api/query-keys/bank-deposit-keys";
import {
	useIgnoreDepositMutation,
	useMatchDepositMutation,
	useUndoDepositMutation,
} from "#hooks/api/use-bank-deposits";
import {
	type BankDeposit,
	type DepositMatch,
	type MatchChoices,
	suggestDeposit,
} from "#lib/bank-import/suggest-deposit";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import { BankMatchDialog } from "./bank-match-dialog";
import { chargeLabel, leaseLabel } from "./match-labels";

const ROW =
	"flex flex-col items-start gap-3 py-4 lg:flex-row lg:items-center lg:justify-between";

function DepositLine({
	deposit,
	note,
}: {
	deposit: BankDeposit;
	note: string;
}) {
	return (
		<div className="min-w-0">
			<p className="mb-0 font-medium wrap-anywhere">
				<span className="tabular-nums">{formatCurrency(deposit.amount)}</span>
				{` · ${deposit.description || "No description"}`}
			</p>
			<p className="mb-0 text-sm text-muted-foreground wrap-anywhere">
				{`${formatDate(deposit.postedOn)} · ${deposit.account}`}
			</p>
			<p className="mb-0 mt-1 text-sm wrap-anywhere">{note}</p>
		</div>
	);
}

/** What the match says, with any part of the deposit it leaves out. */
function describe(
	deposit: BankDeposit,
	match: DepositMatch,
	{ leases, charges, payments }: MatchChoices,
): string {
	const who = leaseLabel(leases.find(({ id }) => match.leaseIds.includes(id)));
	if (match.paymentIds.length > 0) {
		const day = payments.find(({ id }) => match.paymentIds.includes(id));
		return `Already recorded: ${who}, ${formatDate(day?.receivedDate ?? "")}.`;
	}
	const paid = match.charges.map(({ chargeId, amount }) => {
		const charge = charges.find(({ id }) => id === chargeId);
		return `${charge ? chargeLabel(charge) : "Charge"} (${formatCurrency(amount)})`;
	});
	const left =
		deposit.amount -
		match.charges.reduce((total, { amount }) => total + amount, 0);
	return [
		`Looks like ${who}: ${paid.join(", ")}.`,
		...(left > 0.005
			? [`The other ${formatCurrency(left)} won't be recorded.`]
			: []),
	].join(" ");
}

export function BankDeposits() {
	const deposits = useQuery(bankDepositQueries.list());
	const match = useMatchDepositMutation();
	const ignore = useIgnoreDepositMutation();
	const undo = useUndoDepositMutation();
	const [choosing, setChoosing] = useState<BankDeposit | null>(null);
	const [undoing, setUndoing] = useState<ReviewedDeposit | null>(null);
	const [undoOpen, setUndoOpen] = useState(false);
	const busy = match.isPending || ignore.isPending || undo.isPending;

	if (!deposits.data) {
		return (
			<Card>
				<CardHeader>
					<CardTitle>Deposits to review</CardTitle>
				</CardHeader>
				<CardContent>
					<CardLoadState
						failed={deposits.isError}
						failedMessage="Couldn't load your deposits."
						onRetry={() => void deposits.refetch()}
						rowClassName="h-16"
						className="space-y-3"
					/>
				</CardContent>
			</Card>
		);
	}
	const { review, reviewTotal, reviewed, choices } = deposits.data;

	const sendBack = (deposit: ReviewedDeposit) =>
		undo.mutate({
			depositId: deposit.id,
			leaseIds: [...new Set(deposit.payments.map(({ leaseId }) => leaseId))],
		});

	return (
		<>
			{review.length > 0 ? (
				<Card>
					<CardHeader>
						<CardTitle>Deposits to review</CardTitle>
						<CardDescription>
							{reviewTotal > review.length
								? `The newest ${review.length} of ${reviewTotal}. Nothing is recorded until you say so.`
								: "Nothing is recorded until you say so."}
						</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="m-0 list-none divide-y pl-0 [&>li]:mb-0">
							{review.map((deposit) => {
								const found = suggestDeposit(deposit, choices);
								const name = `${formatCurrency(deposit.amount)}, ${deposit.description || formatDate(deposit.postedOn)}`;
								return (
									<li key={deposit.id} className={ROW}>
										<DepositLine
											deposit={deposit}
											note={
												found === "several"
													? "More than one lease fits. Choose which."
													: found === "none"
														? "No match found."
														: describe(deposit, found, choices)
											}
										/>
										<div className="flex shrink-0 flex-wrap gap-2">
											{typeof found === "string" ? null : (
												<Button
													type="button"
													disabled={busy}
													aria-label={`${found.paymentIds.length > 0 ? "Match" : "Record payment"}: ${name}`}
													onClick={() =>
														match.mutate(
															{ depositId: deposit.id, ...found },
															// Refused: what it could be has changed since.
															{ onError: () => void deposits.refetch() },
														)
													}
												>
													{found.paymentIds.length > 0
														? "Match"
														: "Record payment"}
												</Button>
											)}
											<Button
												type="button"
												variant="outline"
												disabled={busy}
												aria-label={`Choose: ${name}`}
												onClick={() => setChoosing(deposit)}
											>
												Choose
											</Button>
											<Button
												type="button"
												variant="ghost"
												disabled={busy}
												aria-label={`Not rent: ${name}`}
												onClick={() => ignore.mutate({ depositId: deposit.id })}
											>
												Not rent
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
						<CardTitle>Reviewed deposits</CardTitle>
						<CardDescription>
							Undo one to send it back to review.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<ul className="m-0 list-none divide-y pl-0 [&>li]:mb-0">
							{reviewed.map((deposit) => (
								<li key={deposit.id} className={ROW}>
									<DepositLine
										deposit={deposit}
										note={
											deposit.payments.length === 0
												? "Not rent"
												: deposit.payments
														.map(
															({ leaseId, amount }) =>
																`${leaseLabel(choices.leases.find(({ id }) => id === leaseId))}: ${formatCurrency(amount)}`,
														)
														.join(" · ")
										}
									/>
									<Button
										type="button"
										variant="outline"
										className="shrink-0"
										disabled={busy}
										aria-label={`Undo: ${formatCurrency(deposit.amount)}, ${deposit.description || formatDate(deposit.postedOn)}`}
										onClick={() => {
											if (deposit.payments.some(({ recorded }) => recorded)) {
												setUndoing(deposit);
												setUndoOpen(true);
											} else sendBack(deposit);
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
				<BankMatchDialog
					deposit={choosing}
					choices={choices}
					onRefused={() => void deposits.refetch()}
					onClose={() => setChoosing(null)}
				/>
			) : null}
			<ConfirmDialog
				open={undoOpen}
				onOpenChange={setUndoOpen}
				title="Undo this match?"
				description="This reverses the payment it recorded on the lease and sends the deposit back to review."
				confirmText="Undo"
				loading={undo.isPending}
				onConfirm={() => {
					if (undoing) sendBack(undoing);
				}}
			/>
		</>
	);
}
