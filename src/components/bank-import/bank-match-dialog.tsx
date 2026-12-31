"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { NativeSelect } from "#components/ui/native-select";
import { useMatchDepositMutation } from "#hooks/api/use-bank-deposits";
import type { BankReviewRow } from "#lib/bank-import/review-row";
import type { MatchChoices } from "#lib/bank-import/suggest-deposit";
import { formatDate } from "#lib/formatters/date";
import { toLedgerScale } from "#lib/ledger/ledger-math";
import { formatCurrency } from "#lib/utils/currency";
import { chargeLabel, leaseLabel } from "./match-labels";

/** Dollars and cents as typed, or null. */
function dollarsTyped(text: string): number | null {
	const plain = text.trim().replace(/^\$/, "").replaceAll(",", "");
	return /^\d+(\.\d{1,2})?$/.test(plain) ? Number(plain) : null;
}

interface BankMatchDialogProps {
	deposit: BankReviewRow;
	choices: MatchChoices;
	/** The match was refused: the choices may be out of date. */
	onRefused: () => void;
	onClose: () => void;
}

/**
 * What one deposit paid, chosen by hand: any of the recorded payments and
 * unpaid charges, across leases when one deposit held several tenants' rent.
 * What is ticked stays listed when another lease is chosen.
 */
export function BankMatchDialog({
	deposit,
	choices,
	onRefused,
	onClose,
}: BankMatchDialogProps) {
	const id = useId();
	const match = useMatchDepositMutation();
	const [leaseId, setLeaseId] = useState("");
	const [paymentIds, setPaymentIds] = useState<readonly string[]>([]);
	/** The ticked charges, with the amount as typed. */
	const [amounts, setAmounts] = useState<ReadonlyMap<string, string>>(
		new Map(),
	);
	const [problem, setProblem] = useState<string | null>(null);

	const labels = new Map(
		choices.leases.map((lease) => [lease.id, leaseLabel(lease)]),
	);
	// A remembered payer's lease is listed only when it has something to tick.
	const leases = choices.leases.filter((lease) =>
		[...choices.payments, ...choices.charges].some(
			(item) => item.leaseId === lease.id,
		),
	);
	const payments = choices.payments.filter(
		(payment) => payment.leaseId === leaseId || paymentIds.includes(payment.id),
	);
	const charges = choices.charges.filter(
		(charge) => charge.leaseId === leaseId || amounts.has(charge.id),
	);
	const matched = toLedgerScale(
		choices.payments
			.filter((payment) => paymentIds.includes(payment.id))
			.reduce((total, { amount }) => total + amount, 0) +
			[...amounts.values()].reduce(
				(total, typed) => total + (dollarsTyped(typed) ?? 0),
				0,
			),
	);
	const left = toLedgerScale(deposit.amount - matched);

	const setAmount = (chargeId: string, typed: string | null) => {
		const next = new Map(amounts);
		if (typed === null) next.delete(chargeId);
		else next.set(chargeId, typed);
		setAmounts(next);
		setProblem(null);
	};

	const findProblem = (): string | null => {
		if (paymentIds.length === 0 && amounts.size === 0)
			return "Tick what this deposit paid.";
		for (const charge of choices.charges) {
			const typed = amounts.get(charge.id);
			if (typed === undefined) continue;
			const amount = dollarsTyped(typed);
			if (amount === null || amount === 0)
				return `Enter an amount for ${chargeLabel(charge)}.`;
			if (amount > charge.owed)
				return `${chargeLabel(charge)} only owes ${formatCurrency(charge.owed)}.`;
		}
		return left < 0
			? `That is ${formatCurrency(-left)} more than the deposit.`
			: null;
	};

	const submit = async () => {
		const found = findProblem();
		setProblem(found);
		if (found) return;
		const used = [...choices.payments, ...choices.charges].filter(
			(item) => paymentIds.includes(item.id) || amounts.has(item.id),
		);
		try {
			await match.mutateAsync({
				depositId: deposit.id,
				leaseIds: [...new Set(used.map((item) => item.leaseId))],
				paymentIds: [...paymentIds],
				charges: [...amounts].map(([chargeId, typed]) => ({
					chargeId,
					amount: dollarsTyped(typed) ?? 0,
				})),
			});
			onClose();
		} catch {
			// The mutation said so in its toast; what is ticked stays.
			onRefused();
		}
	};

	const problemId = `${id}-problem`;
	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<DialogContent>
				<form
					noValidate
					onSubmit={(event) => {
						event.preventDefault();
						void submit();
					}}
				>
					<DialogHeader>
						<DialogTitle>What did this deposit pay?</DialogTitle>
						<DialogDescription className="mb-0 wrap-anywhere">
							{`${formatCurrency(deposit.amount)} on ${formatDate(deposit.postedOn)}. ${deposit.description}`}
						</DialogDescription>
					</DialogHeader>
					<DialogBody>
						{leases.length === 0 ? (
							<p className="my-4 text-sm">
								No lease with rent tracking owes anything around this date. Open
								a lease from the{" "}
								<Link
									href="/rent-roll"
									className="text-primary-text underline decoration-current"
								>
									rent roll
								</Link>{" "}
								to start tracking it, or to start it earlier than you chose.
							</p>
						) : (
							<div className="my-4 flex flex-col gap-4">
								<Field>
									<FieldLabel htmlFor={`${id}-lease`}>Lease</FieldLabel>
									<NativeSelect
										id={`${id}-lease`}
										wrapperClassName="w-full"
										value={leaseId}
										onChange={(event) => setLeaseId(event.target.value)}
									>
										<option value="">Choose a lease</option>
										{leases.map((lease) => (
											<option key={lease.id} value={lease.id}>
												{labels.get(lease.id)}
											</option>
										))}
									</NativeSelect>
								</Field>
								{payments.length > 0 ? (
									<fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
										<legend className="mb-2 text-sm font-medium">
											Payments you already recorded
										</legend>
										{payments.map((payment) => (
											<div key={payment.id} className="flex items-start gap-3">
												<Checkbox
													id={`${id}-${payment.id}`}
													className="mt-0.5"
													checked={paymentIds.includes(payment.id)}
													onCheckedChange={(on) => {
														setPaymentIds(
															on === true
																? [...paymentIds, payment.id]
																: paymentIds.filter(
																		(other) => other !== payment.id,
																	),
														);
														setProblem(null);
													}}
												/>
												<FieldLabel
													htmlFor={`${id}-${payment.id}`}
													className="block font-normal wrap-anywhere"
												>
													{`${formatCurrency(payment.amount)} on ${formatDate(payment.receivedDate)}`}
													<span className="block text-muted-foreground">
														{labels.get(payment.leaseId)}
													</span>
												</FieldLabel>
											</div>
										))}
									</fieldset>
								) : null}
								{charges.length > 0 ? (
									<fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
										<legend className="mb-2 text-sm font-medium">Unpaid</legend>
										{charges.map((charge) => {
											const typed = amounts.get(charge.id);
											const invalid =
												problem !== null &&
												typed !== undefined &&
												!(
													(dollarsTyped(typed) ?? 0) > 0 &&
													(dollarsTyped(typed) ?? 0) <= charge.owed
												);
											return (
												<div
													key={charge.id}
													className="flex flex-wrap items-start gap-3"
												>
													<Checkbox
														id={`${id}-${charge.id}`}
														className="mt-0.5"
														checked={typed !== undefined}
														onCheckedChange={(on) =>
															setAmount(
																charge.id,
																on === true
																	? Math.max(
																			0,
																			Math.min(charge.owed, left),
																		).toFixed(2)
																	: null,
															)
														}
													/>
													<FieldLabel
														htmlFor={`${id}-${charge.id}`}
														className="block min-w-0 flex-1 font-normal wrap-anywhere"
													>
														{`${chargeLabel(charge)}, ${formatCurrency(charge.owed)} unpaid`}
														<span className="block text-muted-foreground">
															{[charge.description, labels.get(charge.leaseId)]
																.filter(Boolean)
																.join(" · ")}
														</span>
													</FieldLabel>
													{typed === undefined ? null : (
														<Input
															className="w-28 text-right tabular-nums"
															inputMode="decimal"
															aria-label={`Amount for ${chargeLabel(charge)}`}
															aria-invalid={invalid}
															aria-describedby={invalid ? problemId : undefined}
															value={typed}
															onChange={(event) =>
																setAmount(charge.id, event.target.value)
															}
														/>
													)}
												</div>
											);
										})}
									</fieldset>
								) : null}
								{leaseId && payments.length + charges.length === 0 ? (
									<p className="mb-0 text-sm text-muted-foreground">
										Nothing unpaid on this lease.
									</p>
								) : null}
								<p className="mb-0 text-sm tabular-nums" aria-live="polite">
									{`${formatCurrency(matched)} of ${formatCurrency(deposit.amount)} matched.`}
									{matched > 0 && left > 0
										? ` The other ${formatCurrency(left)} isn't recorded as rent.`
										: ""}
								</p>
							</div>
						)}
						{problem ? (
							<FieldError id={problemId} className="mb-4">
								{problem}
							</FieldError>
						) : null}
					</DialogBody>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							disabled={match.isPending}
							onClick={onClose}
						>
							Cancel
						</Button>
						<Button
							type="submit"
							disabled={match.isPending || leases.length === 0}
						>
							Save match
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
