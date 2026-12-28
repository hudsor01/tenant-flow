/**
 * A lease's unit turnover (phase 72 TURN-01, TURN-03): the checklist's own
 * row, and the inspection, repairs and unit status its steps read. The two
 * writes of that row are RPCs. A repair is a maintenance request that names
 * the move-out room it came from, one per room (a unique index), so adding
 * the same rooms twice is refused whole.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { CONDITION_RATING_LABELS } from "#components/inspections/inspection-labels";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type {
	TurnoverOverview,
	TurnoverRoom,
} from "#lib/turnover/turnover-steps";
import { uuidSchema } from "#lib/validation/common";
import {
	narrowInspectionEnums,
	narrowInspectionRoomEnums,
} from "#types/sections/inspections";
import { mutationKeys } from "../mutation-keys";

const TURNOVER_SELECT =
	"units(status), unit_turnovers(started_at, ready_at), inspections(id, status, inspection_type, inspection_rooms(id, room_name, room_type, condition_rating, notes, created_at, maintenance_requests(id, status)))" as const;

export const turnoverKeys = {
	all: ["unit-turnovers"] as const,
	forLease: (leaseId: string) => [...turnoverKeys.all, leaseId] as const,
};

export const turnoverQueries = {
	overview: (leaseId: string) =>
		queryOptions({
			queryKey: turnoverKeys.forLease(leaseId),
			queryFn: async (): Promise<TurnoverOverview> => {
				const { data, error } = await createClient()
					.from("leases")
					.select(TURNOVER_SELECT)
					.eq("id", leaseId)
					.eq("inspections.inspection_type", "move_out")
					.order("created_at", {
						referencedTable: "inspections",
						ascending: false,
					})
					.limit(1, { referencedTable: "inspections" })
					.order("created_at", {
						referencedTable: "inspections.inspection_rooms",
					})
					.maybeSingle();
				if (error) handlePostgrestError(error, "unit_turnovers");
				const row = data?.unit_turnovers;
				const found = data?.inspections[0];
				return {
					turnover: row
						? { startedAt: row.started_at, readyAt: row.ready_at }
						: null,
					unitStatus: data?.units?.status ?? null,
					inspection: found
						? {
								id: found.id,
								status: narrowInspectionEnums(found).status,
								rooms: found.inspection_rooms.map((raw) => {
									const room = narrowInspectionRoomEnums(raw);
									return {
										id: room.id,
										name: room.room_name,
										condition: room.condition_rating,
										notes: room.notes,
										// At most one: its room is a unique index.
										repair: room.maintenance_requests[0] ?? null,
									};
								}),
							}
						: null,
				};
			},
			enabled: uuidSchema.safeParse(leaseId).success,
			// Its steps are done on other pages: read it on each visit.
			staleTime: 0,
		}),
};

interface AddRepairsInput {
	unitId: string;
	tenantId: string;
	rooms: readonly TurnoverRoom[];
}

/** What a room's repair says until the owner edits it. */
function repairDraft(room: TurnoverRoom) {
	return {
		inspection_room_id: room.id,
		title: `${room.name}: repair after move-out`,
		description:
			room.notes?.trim() ||
			`Rated ${CONDITION_RATING_LABELS[room.condition].toLowerCase()} in the move-out inspection.`,
		priority: room.condition === "damaged" ? "high" : "normal",
	};
}

export const turnoverMutations = {
	start: () =>
		mutationOptions<void, Error, string>({
			mutationKey: mutationKeys.turnovers.start,
			mutationFn: async (leaseId) => {
				const { error } = await createClient().rpc("start_unit_turnover", {
					p_lease_id: leaseId,
				});
				if (error) handlePostgrestError(error, "unit_turnovers");
			},
		}),

	finish: () =>
		mutationOptions<void, Error, string>({
			mutationKey: mutationKeys.turnovers.finish,
			mutationFn: async (leaseId) => {
				const { error } = await createClient().rpc("finish_unit_turnover", {
					p_lease_id: leaseId,
				});
				if (error) handlePostgrestError(error, "unit_turnovers");
			},
		}),

	addRepairs: () =>
		mutationOptions<void, Error, AddRepairsInput>({
			mutationKey: mutationKeys.turnovers.addRepairs,
			mutationFn: async ({ unitId, tenantId, rooms }) => {
				const user = await getCachedUser();
				const ownerId = requireOwnerUserId(user?.id);
				const { error } = await createClient()
					.from("maintenance_requests")
					.insert(
						rooms.map((room) => ({
							...repairDraft(room),
							owner_user_id: ownerId,
							unit_id: unitId,
							tenant_id: tenantId,
						})),
					);
				if (error) handlePostgrestError(error, "maintenance_requests");
			},
		}),
};
