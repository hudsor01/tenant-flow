"use client";

/**
 * The rooms the move-out inspection flagged. Poor and damaged rooms come
 * ticked; one press adds a maintenance request for each ticked room, with the
 * room's notes. A room can also start a deposit deduction.
 */

import Link from "next/link";
import { useState } from "react";
import { DeductionDialog } from "#components/deposits/deduction-dialog";
import {
	CONDITION_RATING_LABELS,
	conditionVariant,
} from "#components/inspections/inspection-labels";
import { maintenanceStatusLabel } from "#components/maintenance/detail/maintenance-utils";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { FieldLabel } from "#components/ui/field";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import { useAddRepairsMutation } from "#hooks/api/use-unit-turnover";
import { formatCount } from "#lib/formatters/count";
import {
	flaggedRooms,
	needsRepair,
	type TurnoverInspection,
	type TurnoverRoom,
} from "#lib/turnover/turnover-steps";
import { TurnoverStep } from "./turnover-step";

export function RepairsStep({
	lease,
	inspection,
	done,
	held,
}: {
	lease: LeaseDetailRow;
	inspection: TurnoverInspection | null;
	done: boolean;
	/** Deposit dollars held: with none there is nothing to deduct from. */
	held: number;
}) {
	const addRepairs = useAddRepairsMutation(lease.id);
	// Only the owner's own changes: a room not here follows its rating.
	const [ticked, setTicked] = useState<Readonly<Record<string, boolean>>>({});
	const [deducting, setDeducting] = useState<TurnoverRoom | null>(null);

	const rooms = flaggedRooms(inspection);
	const isTicked = (room: TurnoverRoom) => ticked[room.id] ?? needsRepair(room);
	const chosen = rooms.filter((room) => !room.repair && isTicked(room));
	const canAdd = rooms.some((room) => !room.repair);

	const add = () => {
		if (!lease.primary_tenant_id) return;
		addRepairs.mutate({
			unitId: lease.unit_id,
			tenantId: lease.primary_tenant_id,
			rooms: chosen,
		});
	};

	return (
		<>
			<TurnoverStep
				number={3}
				title="Repairs"
				done={done}
				action={
					canAdd ? (
						<Button
							variant="outline"
							size="sm"
							onClick={add}
							disabled={chosen.length === 0 || addRepairs.isPending}
						>
							{addRepairs.isPending
								? "Adding..."
								: chosen.length > 0
									? `Add ${formatCount(chosen.length, "repair")}`
									: "Add repairs"}
						</Button>
					) : null
				}
				details={
					rooms.length > 0 ? (
						<ul className="mt-4 mb-0 list-none divide-y border-t pl-0 [&>li]:mb-0">
							{rooms.map((room) => (
								<RoomItem
									key={room.id}
									room={room}
									ticked={isTicked(room)}
									onTick={(value) =>
										setTicked((current) => ({ ...current, [room.id]: value }))
									}
									onDeduct={held > 0 ? () => setDeducting(room) : null}
								/>
							))}
						</ul>
					) : null
				}
			>
				{rooms.length > 0
					? "Tick the rooms that need work. Each one becomes a maintenance request you can edit and assign."
					: inspection
						? "No rooms rated fair, poor or damaged so far."
						: "Rooms the inspection rates fair, poor or damaged show here."}
			</TurnoverStep>
			<DeductionDialog
				leaseId={lease.id}
				propertyId={lease.unit?.property_id ?? null}
				held={held}
				room={
					deducting
						? {
								id: deducting.id,
								description: deducting.notes?.trim().slice(0, 500) ?? "",
							}
						: undefined
				}
				open={deducting !== null}
				onOpenChange={(open) => {
					if (!open) setDeducting(null);
				}}
			/>
		</>
	);
}

function RoomItem({
	room,
	ticked,
	onTick,
	onDeduct,
}: {
	room: TurnoverRoom;
	ticked: boolean;
	onTick: (value: boolean) => void;
	onDeduct: (() => void) | null;
}) {
	const checkboxId = `repair-${room.id}`;
	const repairLabel = `Repair: ${maintenanceStatusLabel(room.repair?.status ?? "")}`;
	return (
		<li className="flex items-start gap-3 py-3 text-sm last:pb-0">
			{room.repair ? null : (
				<Checkbox
					id={checkboxId}
					aria-label={room.name}
					checked={ticked}
					onCheckedChange={(value) => onTick(value === true)}
				/>
			)}
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2">
					{room.repair ? (
						<span className="wrap-break-word font-medium">{room.name}</span>
					) : (
						<FieldLabel htmlFor={checkboxId} className="wrap-break-word">
							{room.name}
						</FieldLabel>
					)}
					<Badge variant={conditionVariant(room.condition)} size="sm">
						{CONDITION_RATING_LABELS[room.condition]}
					</Badge>
				</div>
				{room.notes ? (
					<p className="mb-0 whitespace-pre-line wrap-break-word text-muted-foreground">
						{room.notes}
					</p>
				) : null}
				{room.repair ? (
					<Link
						href={`/maintenance/${room.repair.id}`}
						aria-label={`${repairLabel}, ${room.name}`}
						className="text-primary-text underline decoration-current"
					>
						{repairLabel}
					</Link>
				) : null}
			</div>
			{onDeduct ? (
				<Button
					variant="ghost"
					size="sm"
					aria-label={`Deduct for ${room.name}`}
					onClick={onDeduct}
				>
					Deduct
				</Button>
			) : null}
		</li>
	);
}
