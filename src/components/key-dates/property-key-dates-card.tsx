"use client";

/**
 * A property's Key dates card (phase 69, COMPLY-01): the dates the owner
 * tracks, soonest first, with finished one-time dates last.
 */

import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { CardLoadState } from "#components/shared/card-load-state";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
} from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
} from "#components/ui/empty";
import {
	type DocumentRow,
	documentQueries,
} from "#hooks/api/query-keys/document-keys";
import {
	type PropertyKeyDate,
	propertyKeyDateQueries,
} from "#hooks/api/query-keys/property-key-date-keys";
import {
	useCompleteKeyDateMutation,
	useDeleteKeyDateMutation,
} from "#hooks/api/use-property-key-dates";
import { useLocalToday } from "#hooks/use-local-today";
import { formatDate } from "#lib/formatters/date";
import type { Property } from "#types/core";
import { documentName } from "./document-name";
import { KeyDateDialog } from "./key-date-dialog";
import {
	dueIn,
	KEY_DATE_KIND_LABELS,
	keyDateName,
	repeatLabel,
} from "./key-date-labels";

interface PropertyKeyDatesCardProps {
	propertyId: string;
	/** A deleted property's page still opens by URL: its dates list, unchanged. */
	propertyStatus: Property["status"];
}

export function PropertyKeyDatesCard({
	propertyId,
	propertyStatus,
}: PropertyKeyDatesCardProps) {
	const today = useLocalToday();
	const dates = useQuery(propertyKeyDateQueries.property(propertyId));
	const documents = useQuery(
		documentQueries.list({ entityType: "property", entityId: propertyId }),
	);
	const complete = useCompleteKeyDateMutation();
	const remove = useDeleteKeyDateMutation();
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<PropertyKeyDate | null>(null);
	const [toDelete, setToDelete] = useState<PropertyKeyDate | null>(null);
	const canAdd = propertyStatus !== "inactive";
	const rows = dates.data ?? [];

	const openDialog = (keyDate: PropertyKeyDate | null) => {
		setEditing(keyDate);
		setOpen(true);
	};

	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
				<div className="grid min-w-0 gap-1.5">
					<h2 data-slot="card-title" className="text-base leading-none">
						Key dates
					</h2>
					<CardDescription>
						Insurance, licenses, property tax, inspections and other deadlines.
					</CardDescription>
				</div>
				{canAdd ? (
					<Button
						variant="outline"
						size="sm"
						className="gap-1.5"
						onClick={() => openDialog(null)}
					>
						<Plus aria-hidden="true" className="size-4" />
						Add key date
					</Button>
				) : null}
			</CardHeader>
			<CardContent>
				{dates.isPending || (dates.isError && dates.data === undefined) ? (
					<CardLoadState
						failed={dates.isError}
						failedMessage="Couldn't load key dates."
						onRetry={() => {
							void dates.refetch();
						}}
						rowClassName="h-12"
						className="space-y-2"
					/>
				) : rows.length === 0 ? (
					<Empty className="p-6 md:p-6">
						<EmptyMedia variant="icon">
							<CalendarClock aria-hidden="true" />
						</EmptyMedia>
						<EmptyHeader>
							<EmptyDescription className="mb-0">
								No key dates for this property yet.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<ul className="m-0 divide-y divide-border pl-0 [&>li]:mb-0">
						{rows.map((keyDate) => (
							<KeyDateRow
								key={keyDate.id}
								keyDate={keyDate}
								today={today}
								file={documents.data?.rows.find(
									(row) => row.id === keyDate.document_id,
								)}
								completing={
									complete.isPending && complete.variables?.id === keyDate.id
								}
								onComplete={() =>
									complete.mutate({
										id: keyDate.id,
										dueDate: keyDate.due_date,
										today,
									})
								}
								onEdit={() => openDialog(keyDate)}
								onDelete={() => setToDelete(keyDate)}
							/>
						))}
					</ul>
				)}
			</CardContent>
			<KeyDateDialog
				propertyId={propertyId}
				keyDate={editing}
				open={open}
				onOpenChange={setOpen}
			/>
			<ConfirmDialog
				open={toDelete !== null}
				onOpenChange={(next) => {
					if (!next) setToDelete(null);
				}}
				title="Delete this key date?"
				description="It is removed for good. A linked file stays in Documents."
				confirmText="Delete"
				loading={remove.isPending}
				onConfirm={() => {
					if (!toDelete) return;
					remove.mutate(toDelete.id, { onSettled: () => setToDelete(null) });
				}}
			/>
		</Card>
	);
}

function KeyDateRow({
	keyDate,
	today,
	file,
	completing,
	onComplete,
	onEdit,
	onDelete,
}: {
	keyDate: PropertyKeyDate;
	today: string;
	file: DocumentRow | undefined;
	completing: boolean;
	onComplete: () => void;
	onEdit: () => void;
	onDelete: () => void;
}) {
	const name = keyDateName(keyDate);
	const due = dueIn(keyDate.due_date, today);
	const details = [
		keyDate.label ? KEY_DATE_KIND_LABELS[keyDate.kind] : null,
		`Due ${formatDate(keyDate.due_date)}`,
		keyDate.repeat_months === null ? null : repeatLabel(keyDate.repeat_months),
		keyDate.last_completed_on && !keyDate.completed_on
			? `Last done ${formatDate(keyDate.last_completed_on)}`
			: null,
	].filter(Boolean);
	return (
		<li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
			<div className="min-w-0 flex-1 basis-48">
				<div className="flex flex-wrap items-baseline gap-x-2">
					<span className="text-sm font-medium wrap-anywhere">{name}</span>
					<span
						className={`text-xs font-semibold ${keyDate.completed_on ? "text-success-text" : due.tone}`}
					>
						{keyDate.completed_on
							? `Done ${formatDate(keyDate.completed_on)}`
							: due.text}
					</span>
				</div>
				<p className="mb-0 text-xs text-muted-foreground">
					{details.join(" · ")}
				</p>
				{keyDate.notes ? (
					<p className="mb-0 mt-1 whitespace-pre-wrap text-sm wrap-anywhere">
						{keyDate.notes}
					</p>
				) : null}
				{file?.signed_url ? (
					<a
						href={file.signed_url}
						target="_blank"
						rel="noopener noreferrer"
						className="text-sm font-medium text-primary-text wrap-anywhere hover:underline"
					>
						{documentName(file)}
					</a>
				) : null}
			</div>
			<div className="flex shrink-0 items-center gap-1">
				{keyDate.completed_on ? null : (
					<Button
						variant="outline"
						size="sm"
						className="gap-1.5"
						disabled={completing}
						aria-label={`Mark done: ${name}`}
						onClick={onComplete}
					>
						<Check aria-hidden="true" className="size-4" />
						Mark done
					</Button>
				)}
				<Button
					variant="ghost"
					size="icon"
					aria-label={`Edit ${name}`}
					onClick={onEdit}
				>
					<Pencil aria-hidden="true" className="size-4" />
				</Button>
				<Button
					variant="ghost"
					size="icon"
					aria-label={`Delete ${name}`}
					onClick={onDelete}
				>
					<Trash2 aria-hidden="true" className="size-4" />
				</Button>
			</div>
		</li>
	);
}
