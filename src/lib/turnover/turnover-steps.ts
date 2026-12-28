/**
 * What a unit's turnover still needs (phase 72), read from the records each
 * step points at. It is advice: no step waits on another, and an owner can
 * mark the unit ready with any of them open.
 */

import type {
	ConditionRating,
	InspectionStatus,
} from "#types/sections/inspections";

/** The leases a tenant can move out of, as `start_unit_turnover` checks. */
const TURNOVER_LEASE_STATUSES: readonly string[] = [
	"active",
	"ended",
	"terminated",
	"expired",
];

export function canTurnOver(leaseStatus: string): boolean {
	return TURNOVER_LEASE_STATUSES.includes(leaseStatus);
}

export interface TurnoverRepair {
	id: string;
	status: string;
}

export interface TurnoverRoom {
	id: string;
	name: string;
	condition: ConditionRating;
	notes: string | null;
	repair: TurnoverRepair | null;
}

export interface TurnoverInspection {
	id: string;
	status: InspectionStatus;
	rooms: TurnoverRoom[];
}

export interface UnitTurnover {
	startedAt: string;
	readyAt: string | null;
}

export interface TurnoverOverview {
	turnover: UnitTurnover | null;
	unitStatus: string | null;
	/** The lease's latest move-out inspection. */
	inspection: TurnoverInspection | null;
}

/** Rated poor or damaged: a repair is suggested. */
export function needsRepair(room: TurnoverRoom): boolean {
	return room.condition === "poor" || room.condition === "damaged";
}

/** The rooms worth a look: those, plus any rated fair or with a repair. */
export function flaggedRooms(
	inspection: TurnoverInspection | null,
): TurnoverRoom[] {
	return (inspection?.rooms ?? []).filter(
		(room) =>
			needsRepair(room) || room.condition === "fair" || room.repair !== null,
	);
}

function isRepairClosed(repair: TurnoverRepair): boolean {
	return repair.status === "completed" || repair.status === "cancelled";
}

function isInspected(inspection: TurnoverInspection | null): boolean {
	return (
		inspection !== null &&
		inspection.status !== "pending" &&
		inspection.status !== "in_progress"
	);
}

export interface TurnoverProgress {
	movedOut: boolean;
	inspected: boolean;
	repaired: boolean;
	depositSettled: boolean;
}

export function turnoverProgress({
	inspection,
	movedOutOn,
	depositAgreed,
	depositEntries,
	depositHeld,
}: {
	inspection: TurnoverInspection | null;
	movedOutOn: string | null;
	/** `leases.security_deposit`, in dollars. */
	depositAgreed: number;
	depositEntries: number;
	depositHeld: number;
}): TurnoverProgress {
	const inspected = isInspected(inspection);
	return {
		movedOut: movedOutOn !== null,
		inspected,
		repaired:
			inspected &&
			flaggedRooms(inspection).every((room) =>
				room.repair ? isRepairClosed(room.repair) : !needsRepair(room),
			),
		depositSettled:
			depositEntries > 0 ? depositHeld === 0 : depositAgreed === 0,
	};
}

/** How many of the steps before "Unit ready" are still open. */
export function openSteps(progress: TurnoverProgress): number {
	return Object.values(progress).filter((done) => !done).length;
}
