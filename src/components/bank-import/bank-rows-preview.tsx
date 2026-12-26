"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { ScrollRegion } from "#components/ui/scroll-region";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import type { BankTransactions } from "#lib/bank-import/read-transactions";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";

const PAGE = 50;
/** Enough to see what is wrong with a file without listing all of it. */
const UNREADABLE_SHOWN = 10;

function Figure({ label, value }: { label: string; value: string }) {
	return (
		<div>
			<dt className="text-sm text-muted-foreground">{label}</dt>
			<dd className="ml-0 text-lg font-medium tabular-nums">{value}</dd>
		</div>
	);
}

/** What the file says: its totals, any row it can't read, and the rows. */
export function BankRowsPreview({
	rows,
	repeated,
}: {
	rows: BankTransactions;
	/** The lines saved before, which saving skips. */
	repeated: ReadonlySet<number>;
}) {
	const [shown, setShown] = useState(PAGE);
	const { transactions, unreadable, noAmount, from, to } = rows;
	const hidden = transactions.length - shown;

	return (
		<div className="flex flex-col items-stretch gap-4">
			<dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				<Figure label="Transactions" value={String(transactions.length)} />
				<Figure
					label="Dates"
					value={
						from && to
							? from === to
								? formatDate(from)
								: `${formatDate(from)} to ${formatDate(to)}`
							: "None"
					}
				/>
				<Figure label="Money in" value={formatCurrency(rows.moneyIn)} />
				<Figure label="Money out" value={formatCurrency(rows.moneyOut)} />
			</dl>
			{noAmount > 0 ? (
				<p className="mb-0 text-sm text-muted-foreground">
					{`${formatCount(noAmount, "row")} with no amount left out, such as a beginning balance.`}
				</p>
			) : null}
			{unreadable.length > 0 ? (
				<Alert>
					<AlertTriangle aria-hidden="true" />
					<AlertTitle>
						{`${formatCount(unreadable.length, "row")} can't be read`}
					</AlertTitle>
					<AlertDescription>
						<ul className="m-0 flex list-none flex-col gap-1 pl-0 [&>li]:mb-0">
							{unreadable.slice(0, UNREADABLE_SHOWN).map(({ line, reason }) => (
								<li key={line} className="wrap-anywhere">
									{`Line ${line}: ${reason}`}
								</li>
							))}
							{unreadable.length > UNREADABLE_SHOWN ? (
								<li>{`And ${unreadable.length - UNREADABLE_SHOWN} more.`}</li>
							) : null}
						</ul>
					</AlertDescription>
				</Alert>
			) : null}
			{transactions.length > 0 ? (
				<ScrollRegion className="overflow-x-auto rounded-md border">
					<Table aria-label="Transactions in the file">
						<TableHeader>
							<TableRow>
								<TableHead className="hidden sm:table-cell">Date</TableHead>
								<TableHead>Description</TableHead>
								<TableHead className="text-right">Amount</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{transactions.slice(0, shown).map((row) => (
								<TableRow key={row.line}>
									<TableCell className="hidden whitespace-nowrap sm:table-cell">
										{formatDate(row.date)}
									</TableCell>
									<TableCell className="whitespace-normal wrap-anywhere">
										{row.description || "No description"}
										{repeated.has(row.line) ? (
											<span className="block text-muted-foreground">
												Already saved
											</span>
										) : null}
										{/* A phone has no room for a column of dates. */}
										<span className="block text-muted-foreground sm:hidden">
											{formatDate(row.date)}
										</span>
									</TableCell>
									<TableCell
										className={cn(
											"text-right tabular-nums",
											row.amount > 0 && "text-success-text",
										)}
									>
										{`${row.amount > 0 ? "+" : ""}${formatCurrency(row.amount)}`}
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</ScrollRegion>
			) : null}
			{hidden > 0 ? (
				<Button
					type="button"
					variant="outline"
					className="self-start"
					onClick={() => setShown(shown + PAGE)}
				>
					{`Show ${Math.min(PAGE, hidden)} more of ${hidden}`}
				</Button>
			) : null}
		</div>
	);
}
