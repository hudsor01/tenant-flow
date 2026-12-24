"use client";

/**
 * The lease's Security deposit card (66.6 DEP-01): what the owner holds, set
 * beside what the lease agrees, and each entry behind it. A reversed entry and
 * its reversal net to zero, so the list shows the original once, struck
 * through, and leaves the reversal row out.
 */

import { useQuery } from "@tanstack/react-query";
import { Plus, Undo2 } from "lucide-react";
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
import { formatDate } from "#lib/formatters/date";
import { createLogger } from "#lib/frontend-logger";
import { toLedgerScale } from "#lib/ledger/ledger-math";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { RecordDepositDialog } from "./record-deposit-dialog";

const logger = createLogger({ component: "DepositCard" });

interface DepositCardProps {
	leaseId: string;
	/** `leases.security_deposit`: the amount agreed, in dollars. */
	agreedDeposit: number;
}

/** How what is held compares with the lease; null when they agree. */
function differenceNote(held: number, agreed: number): string | null {
	const difference = toLedgerScale(agreed - held);
	if (difference > 0) return `${formatCurrency(difference)} not yet recorded`;
	if (difference < 0)
		return `${formatCurrency(-difference)} more than the lease`;
	return null;
}

export function DepositCard({ leaseId, agreedDeposit }: DepositCardProps) {
	const { data, isError, refetch } = useQuery(depositQueries.entries(leaseId));
	const reverse = useReverseDepositMutation(leaseId);
	const [recording, setRecording] = useState(false);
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

	const held = toLedgerScale(
		(data ?? []).reduce((sum, entry) => sum + entry.amount, 0),
	);
	const reversedIds = new Set((data ?? []).map((entry) => entry.reversesId));
	const received = (data ?? []).filter((entry) => entry.reversesId === null);
	const note = differenceNote(held, agreedDeposit);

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
						</div>
						{received.length > 0 ? (
							<ul className="m-0 divide-y border-y pl-0 [&>li]:mb-0">
								{received.map((entry) => (
									<DepositEntryItem
										key={entry.id}
										entry={entry}
										isReversed={reversedIds.has(entry.id)}
										onReverse={() => setReversing(entry)}
									/>
								))}
							</ul>
						) : null}
						<Button
							variant="outline"
							className="w-full"
							onClick={() => setRecording(true)}
						>
							<Plus aria-hidden="true" className="size-4" />
							Record deposit
						</Button>
						<p className="mb-0 text-xs text-muted-foreground">
							Kept apart from rent. Not in your reports yet.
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
				leaseId={leaseId}
				outstanding={toLedgerScale(agreedDeposit - held)}
				open={recording}
				onOpenChange={setRecording}
			/>
			<ConfirmDialog
				open={reversing !== null}
				onOpenChange={(open) => {
					if (!open) setReversing(null);
				}}
				title="Reverse this deposit entry?"
				description={
					reversing
						? `${formatCurrency(reversing.amount)} comes off the amount held. The entry stays in the list, marked Reversed.`
						: ""
				}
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
	const amount = formatCurrency(entry.amount);
	const date = formatDate(entry.entryDate);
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
				<span className="block wrap-break-word text-muted-foreground">
					{date}
					{entry.heldWhere ? `, ${entry.heldWhere}` : ""}
				</span>
			</div>
			{isReversed ? (
				<span className="shrink-0 text-muted-foreground">Reversed</span>
			) : (
				<IconButton
					variant="ghost"
					label={`Reverse entry: ${amount}, ${date}`}
					onClick={onReverse}
				>
					<Undo2 aria-hidden="true" className="size-4" />
				</IconButton>
			)}
		</li>
	);
}
