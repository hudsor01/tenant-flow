"use client";

/**
 * The lease's Security deposit card (66.6 DEP-01, DEP-02): what the owner
 * holds, what the lease agrees, and each amount received, deducted and
 * returned. A reversed entry and its reversal net to zero, so the list shows
 * the original once, struck through, and leaves the reversal row out.
 */

import { useQuery } from "@tanstack/react-query";
import { FileText, Minus, Plus, Undo, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import { IconButton } from "#components/ui/icon-button";
import { Skeleton } from "#components/ui/skeleton";
import {
	type DepositEntry,
	depositQueries,
} from "#hooks/api/query-keys/deposit-keys";
import { useReverseDepositMutation } from "#hooks/api/use-deposits";
import { useLocalToday } from "#hooks/use-local-today";
import { stateDepositRule } from "#lib/deposits/state-deposit-rule";
import { formatDate } from "#lib/formatters/date";
import { createLogger } from "#lib/frontend-logger";
import { toLedgerScale } from "#lib/ledger/ledger-math";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { DeductionDialog } from "./deduction-dialog";
import { DEDUCTION_REASON_LABELS } from "./deduction-reasons";
import { DepositLetterDialog } from "./deposit-letter-dialog";
import { DepositRule } from "./deposit-rule";
import { MovedOutDialog } from "./moved-out-dialog";
import { RecordDepositDialog } from "./record-deposit-dialog";
import { ReturnDialog } from "./return-dialog";

const logger = createLogger({ component: "DepositCard" });

type OpenDialog =
	| "record"
	| "deduct"
	| "return"
	| "moved-out"
	| "letter"
	| null;

interface DepositCardProps {
	leaseId: string;
	/** `leases.security_deposit`: the amount agreed, in dollars. */
	agreedDeposit: number;
	propertyId: string | null;
	/** The property's two-letter state: deposit law follows the property. */
	propertyState: string | null;
}

/** The dollars of these kinds, reversals netted out. */
function totalOf(
	entries: readonly DepositEntry[],
	...kinds: ReadonlyArray<DepositEntry["kind"]>
): number {
	return toLedgerScale(
		entries
			.filter((entry) => kinds.includes(entry.kind))
			.reduce((sum, entry) => sum + entry.amount, 0),
	);
}

/** How what was received compares with the lease; null when they agree. */
function differenceNote(received: number, agreed: number): string | null {
	const difference = toLedgerScale(agreed - received);
	if (difference > 0) return `${formatCurrency(difference)} not yet recorded`;
	if (difference < 0)
		return `${formatCurrency(-difference)} more than the lease`;
	return null;
}

function entryLabel(entry: DepositEntry): string {
	if (entry.kind === "deduction")
		return entry.reason ? DEDUCTION_REASON_LABELS[entry.reason] : "Deduction";
	return entry.kind === "returned" ? "Returned" : "Received";
}

function reversalBody(entry: DepositEntry): string {
	const amount = formatCurrency(Math.abs(entry.amount));
	const effect =
		entry.kind === "received"
			? `${amount} comes off the amount held.`
			: `${amount} goes back to the amount held.`;
	const rent =
		entry.reason === "unpaid_rent"
			? " The payment it recorded on the rent ledger is reversed too."
			: "";
	return `${effect}${rent} The entry stays in the list, marked Reversed.`;
}

export function DepositCard({
	leaseId,
	agreedDeposit,
	propertyId,
	propertyState,
}: DepositCardProps) {
	const { data, isError, refetch } = useQuery(depositQueries.entries(leaseId));
	const { data: moveOut } = useQuery(depositQueries.moveOut(leaseId));
	const today = useLocalToday();
	const reverse = useReverseDepositMutation(leaseId);
	const [dialog, setDialog] = useState<OpenDialog>(null);
	const [reversing, setReversing] = useState<DepositEntry | null>(null);

	const confirmReversal = async () => {
		if (!reversing) return;
		try {
			await reverse.mutateAsync({ entryId: reversing.id });
			setReversing(null);
		} catch (error) {
			logger.error("Reverse deposit entry failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	const entries = data ?? [];
	const held = totalOf(entries, "received", "deduction", "returned");
	const received = totalOf(entries, "received");
	const paidOut = [
		{ label: "deducted", amount: totalOf(entries, "deduction") },
		{ label: "returned", amount: totalOf(entries, "returned") },
	]
		.filter(({ amount }) => amount !== 0)
		.map(({ label, amount }) => `${formatCurrency(-amount)} ${label}`);
	const reversedIds = new Set(entries.map((entry) => entry.reversesId));
	const listed = entries.filter((entry) => entry.reversesId === null);
	const note = differenceNote(received, agreedDeposit);
	const rule = stateDepositRule(propertyState);
	// Something was kept or returned, so there is something to itemize.
	const canWriteLetter = paidOut.length > 0;

	const movedOutOn = moveOut?.movedOutOn ?? null;
	const tenantDay = moveOut?.tenantMoveOutDate ?? "";
	// A move-out still to come is not a day the tenant moved out.
	const suggestedDay = movedOutOn ?? (tenantDay <= today ? tenantDay : "");

	const dialogProps = (name: OpenDialog) => ({
		leaseId,
		open: dialog === name,
		onOpenChange: (open: boolean) => setDialog(open ? name : null),
	});

	return (
		<Card>
			<CardHeader className="pb-3">
				<CardTitle className="text-base">Security deposit</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{data ? (
					<>
						<div>
							<p className="mb-0 text-sm text-muted-foreground">Held</p>
							<p className="mb-0 text-xl font-semibold tabular-nums">
								{formatCurrency(held)}
							</p>
							<p className="mb-0 text-sm text-muted-foreground">
								{formatCurrency(agreedDeposit)} in the lease
								{note ? `, ${note}` : ""}
							</p>
							{paidOut.length > 0 ? (
								<p className="mb-0 text-sm text-muted-foreground">
									{[`${formatCurrency(received)} received`, ...paidOut].join(
										", ",
									)}
								</p>
							) : null}
						</div>
						{listed.length > 0 ? (
							<ul className="m-0 divide-y border-y pl-0 [&>li]:mb-0">
								{listed.map((entry) => (
									<DepositEntryItem
										key={entry.id}
										entry={entry}
										isReversed={reversedIds.has(entry.id)}
										onReverse={() => setReversing(entry)}
									/>
								))}
							</ul>
						) : null}
						{listed.length > 0 && moveOut ? (
							<div className="flex items-center justify-between gap-2 text-sm">
								<p className="mb-0">
									<span className="block text-muted-foreground">
										Tenant moved out
									</span>
									{movedOutOn ? formatDate(movedOutOn) : "Not recorded"}
								</p>
								<Button
									variant="outline"
									size="sm"
									aria-label={
										movedOutOn ? "Change move-out day" : "Set move-out day"
									}
									onClick={() => setDialog("moved-out")}
								>
									{movedOutOn ? "Change" : "Set"}
								</Button>
							</div>
						) : null}
						{listed.length > 0 && moveOut && rule ? (
							<DepositRule
								rule={rule}
								movedOutOn={movedOutOn}
								isHeld={held > 0}
								today={today}
							/>
						) : null}
						<div className="flex flex-col gap-2">
							{canWriteLetter ? (
								<Button
									variant="outline"
									className="w-full"
									onClick={() => setDialog("letter")}
								>
									<FileText aria-hidden="true" className="size-4" />
									Deposit letter
								</Button>
							) : null}
							{held > 0 ? (
								<>
									<Button
										variant="outline"
										className="w-full"
										onClick={() => setDialog("deduct")}
									>
										<Minus aria-hidden="true" className="size-4" />
										Add deduction
									</Button>
									<Button
										variant="outline"
										className="w-full"
										onClick={() => setDialog("return")}
									>
										<Undo aria-hidden="true" className="size-4" />
										Record return
									</Button>
								</>
							) : null}
							<Button
								variant="outline"
								className="w-full"
								onClick={() => setDialog("record")}
							>
								<Plus aria-hidden="true" className="size-4" />
								Record deposit
							</Button>
						</div>
						<p className="mb-0 text-xs text-muted-foreground">
							Kept apart from rent. Counted in your balance sheet, income
							statement and cash flow.
						</p>
					</>
				) : isError ? (
					<div className="space-y-3">
						<p className="mb-0 text-sm text-muted-foreground">
							We couldn't load this lease's deposits.
						</p>
						<Button variant="outline" size="sm" onClick={() => void refetch()}>
							Try again
						</Button>
					</div>
				) : (
					<div role="status" aria-label="Loading security deposit">
						<Skeleton className="h-16 w-full" />
					</div>
				)}
			</CardContent>
			<RecordDepositDialog
				{...dialogProps("record")}
				outstanding={toLedgerScale(agreedDeposit - received)}
			/>
			<DeductionDialog
				{...dialogProps("deduct")}
				propertyId={propertyId}
				held={held}
			/>
			<ReturnDialog
				{...dialogProps("return")}
				held={held}
				movedOutOn={suggestedDay}
			/>
			<DepositLetterDialog {...dialogProps("letter")} />
			<MovedOutDialog {...dialogProps("moved-out")} movedOutOn={suggestedDay} />
			<ConfirmDialog
				open={reversing !== null}
				onOpenChange={(open) => {
					if (!open) setReversing(null);
				}}
				title="Reverse this deposit entry?"
				description={reversing ? reversalBody(reversing) : ""}
				confirmText="Reverse entry"
				confirmVariant="destructive"
				onConfirm={confirmReversal}
				loading={reverse.isPending}
			/>
		</Card>
	);
}

function DepositEntryItem({
	entry,
	isReversed,
	onReverse,
}: {
	entry: DepositEntry;
	isReversed: boolean;
	onReverse: () => void;
}) {
	const amount = formatCurrency(Math.abs(entry.amount));
	const date = formatDate(entry.entryDate);
	const label = entryLabel(entry);
	const details = [
		entry.heldWhere ?? entry.description,
		entry.roomName ? `Room: ${entry.roomName}` : null,
		entry.expenseName ? `Expense: ${entry.expenseName}` : null,
	].filter((line): line is string => line !== null);
	return (
		<li className="flex items-center justify-between gap-2 py-2 text-sm">
			<div className="min-w-0">
				<span
					className={cn(
						"block font-medium tabular-nums",
						isReversed && "text-muted-foreground line-through",
					)}
				>
					{amount}
				</span>
				<span className="block text-muted-foreground">
					{label}, {date}
				</span>
				{details.map((line) => (
					<span
						key={line}
						className="block wrap-break-word text-muted-foreground"
					>
						{line}
					</span>
				))}
			</div>
			{isReversed ? (
				<span className="shrink-0 text-muted-foreground">Reversed</span>
			) : (
				<IconButton
					variant="ghost"
					label={`Reverse entry: ${label}, ${amount}, ${date}`}
					onClick={onReverse}
				>
					<Undo2 aria-hidden="true" className="size-4" />
				</IconButton>
			)}
		</li>
	);
}
