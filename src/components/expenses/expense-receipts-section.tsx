"use client";

import { useQuery } from "@tanstack/react-query";
import { DocumentsSection } from "#components/documents/documents-section";
import { Skeleton } from "#components/ui/skeleton";
import {
	type ExpenseRow,
	expenseQueries,
} from "#hooks/api/query-keys/expense-keys";

/**
 * A saved expense's receipts. A split receipt's file is stored under one of
 * its parts and shown on every one of them, so its section waits for the parts:
 * without them it would say there is no receipt.
 */
export function ExpenseReceiptsSection({ expense }: { expense: ExpenseRow }) {
	const splitId = expense.split_id;
	const splitQuery = useQuery({
		...expenseQueries.split(splitId ?? ""),
		enabled: splitId !== null,
	});
	if (splitQuery.isLoading) return <Skeleton className="h-24 w-full" />;
	const otherParts = (splitQuery.data ?? [])
		.map((part) => part.id)
		.filter((id) => id !== expense.id);
	return (
		<>
			{splitQuery.isError ? (
				<p className="mb-0 text-sm text-muted-foreground">
					Couldn't load the receipts saved with the other parts. Close this and
					open it again to retry.
				</p>
			) : null}
			<DocumentsSection
				entityType="expense"
				entityId={expense.id}
				defaultCategory="receipt"
				embedded
				title="Receipts"
				{...(otherParts.length > 0 ? { sharedWith: otherParts } : {})}
			/>
		</>
	);
}
