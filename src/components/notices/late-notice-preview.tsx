"use client";

/**
 * The late notice as the dialog previews it (66.5 UI-SPEC S6 item 3, UI-17):
 * React markup built from the same `LateNoticeData` that `buildLateNoticeHtml`
 * renders to the PDF, so the preview and the document cannot disagree. It
 * renders text only: never the HTML string, never an iframe (T-66.5-80).
 */

import { useId } from "react";
import {
	Table,
	TableBody,
	TableCell,
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import { formatDate } from "#lib/formatters/date";
import { lateFeeTerms } from "#lib/ledger/late-fee-terms";
import {
	type LateNoticeData,
	lateNoticeHeading,
} from "#lib/notices/late-rent-notice-html";
import { formatCurrency } from "#lib/utils/currency";

const MONEY_CELL = "text-right tabular-nums whitespace-nowrap";

export function LateNoticePreview({ data }: { data: LateNoticeData }) {
	const headingId = useId();
	const ownerName = data.ownerName?.trim() || null;
	const place = [data.propertyAddress, data.unitLabel]
		.filter((part): part is string => Boolean(part))
		.join(", ");
	const note = data.note.trim();

	return (
		// grid gap, not space-y: a space-y child's mb-0 would flatten the rung,
		// and each <p> needs mb-0 against the base `p` margin.
		<section
			aria-labelledby={headingId}
			className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4"
		>
			<h3 id={headingId} className="text-base font-medium">
				{lateNoticeHeading(data)}
			</h3>
			<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
				<dt className="text-muted-foreground">To</dt>
				<dd>{data.tenantName}</dd>
				<dt className="text-muted-foreground">Property</dt>
				<dd>{place}</dd>
				<dt className="text-muted-foreground">From</dt>
				<dd className="wrap-break-word">
					{ownerName ? `${ownerName}, ${data.ownerEmail}` : data.ownerEmail}
				</dd>
				<dt className="text-muted-foreground">Date</dt>
				<dd>{formatDate(data.noticeDate)}</dd>
			</dl>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Description</TableHead>
						<TableHead className="hidden sm:table-cell">Due date</TableHead>
						<TableHead className="hidden text-right sm:table-cell">
							Amount
						</TableHead>
						<TableHead className="text-right">Unpaid</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.lines.map((line, index) => (
						<TableRow key={`${line.dueDate}-${index}`}>
							<TableCell>
								<span className="block">{line.description}</span>
								<span className="block text-xs text-muted-foreground sm:hidden">
									Due {formatDate(line.dueDate)}
								</span>
							</TableCell>
							<TableCell className="hidden sm:table-cell">
								{formatDate(line.dueDate)}
							</TableCell>
							<TableCell className={`hidden sm:table-cell ${MONEY_CELL}`}>
								{formatCurrency(line.amount)}
							</TableCell>
							<TableCell className={MONEY_CELL}>
								{formatCurrency(line.unpaid)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
				<TableFooter>
					<TableRow>
						<TableCell>Total owed</TableCell>
						<TableCell className="hidden sm:table-cell" />
						<TableCell className="hidden sm:table-cell" />
						<TableCell className={`font-medium ${MONEY_CELL}`}>
							{formatCurrency(data.totalOwed)}
						</TableCell>
					</TableRow>
				</TableFooter>
			</Table>
			{data.lateFee ? (
				<p className="mb-0 text-sm">
					Your lease provides for a late fee of{" "}
					{lateFeeTerms(data.lateFee.amount, data.lateFee.graceDays)}.
				</p>
			) : null}
			{note ? <p className="mb-0 text-sm whitespace-pre-line">{note}</p> : null}
			<p className="mb-0 text-xs text-muted-foreground">
				This is a reminder of an unpaid balance under your lease. It is not a
				legal notice.
			</p>
		</section>
	);
}
