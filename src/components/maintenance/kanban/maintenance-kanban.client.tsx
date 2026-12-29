"use client";

import {
	closestCorners,
	DndContext,
	DragEndEvent,
	DragOverlay,
	DragStartEvent,
	PointerSensor,
	useDroppable,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import { createSnapModifier, restrictToWindowEdges } from "@dnd-kit/modifiers";
import {
	SortableContext,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useQueryClient } from "@tanstack/react-query";
import {
	AlertTriangle,
	CheckCircle,
	Clock,
	Pause,
	RotateCcw,
	UserCheck,
	XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { BlurFade } from "#components/ui/blur-fade";
import {
	maintenanceQueries,
	maintenanceStatusColumns,
} from "#hooks/api/query-keys/maintenance-keys";
import type { MaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";
import type { MaintenanceStatus } from "#types/core";
import { MaintenanceCard } from "../cards/maintenance-card";
import { MaintenanceSortableCard } from "../cards/maintenance-sortable-card";
import { CompleteRequestDialog } from "../detail/complete-request-dialog";

const logger = createLogger({ component: "MaintenanceKanban" });

interface ColumnConfig {
	id: MaintenanceStatus;
	title: string;
	colorClass: string;
	icon: ReactNode;
}

const COLUMNS: ColumnConfig[] = [
	{
		id: "open",
		title: "Open",
		colorClass: "bg-warning/10",
		icon: <Clock className="w-4 h-4 text-warning" />,
	},
	{
		id: "assigned",
		title: "Assigned",
		colorClass: "bg-primary/10",
		icon: <UserCheck className="w-4 h-4 text-primary" />,
	},
	{
		id: "in_progress",
		title: "In Progress",
		colorClass: "bg-primary/10",
		icon: <AlertTriangle className="w-4 h-4 text-primary" />,
	},
	{
		id: "needs_reassignment",
		title: "Needs Reassignment",
		colorClass: "bg-warning/10",
		icon: <RotateCcw className="w-4 h-4 text-warning-text" />,
	},
	{
		id: "completed",
		title: "Completed",
		colorClass: "bg-success/10",
		icon: <CheckCircle className="w-4 h-4 text-success" />,
	},
	{
		id: "on_hold",
		title: "On Hold",
		colorClass: "bg-muted",
		icon: <Pause className="w-4 h-4 text-muted-foreground" />,
	},
	{
		id: "cancelled",
		title: "Cancelled",
		colorClass: "bg-muted",
		icon: <XCircle className="w-4 h-4 text-muted-foreground" />,
	},
];

// The set of valid, droppable status ids (drives the type guard below).
const VALID_STATUS_IDS: ReadonlySet<string> = new Set(COLUMNS.map((c) => c.id));

function isMaintenanceStatus(value: unknown): value is MaintenanceStatus {
	return typeof value === "string" && VALID_STATUS_IDS.has(value);
}

/**
 * Resolve the target status of a drop from the droppable's data payload.
 * Column droppables carry `{ type: "column", status }`; sortable cards carry
 * `{ type: "maintenance-request", columnId }`. Dropping on a card resolves to
 * that card's column. Never returns the raw `over.id` (a card UUID).
 */
function resolveDropStatus(
	overData: Record<string, unknown> | undefined,
): MaintenanceStatus | null {
	if (!overData) return null;
	if (overData.type === "column" && isMaintenanceStatus(overData.status)) {
		return overData.status;
	}
	if (
		overData.type === "maintenance-request" &&
		isMaintenanceStatus(overData.columnId)
	) {
		return overData.columnId;
	}
	return null;
}

function getDaysOpen(timestamp: string | null | undefined): number {
	if (!timestamp) return 0;
	const date = new Date(timestamp);
	const now = new Date();
	const diff = now.getTime() - date.getTime();
	return Math.floor(diff / (1000 * 60 * 60 * 24));
}

interface KanbanColumnProps {
	column: ColumnConfig;
	requests: MaintenanceListRow[];
	columnIndex: number;
	onView: (id: string) => void;
}

function KanbanColumn({
	column,
	requests,
	columnIndex,
	onView,
}: KanbanColumnProps) {
	// Register the whole column (incl. its empty-state area) as a drop target.
	const { setNodeRef } = useDroppable({
		id: column.id,
		data: { type: "column", status: column.id },
	});

	// Sort by age (oldest first for open/in_progress, newest first for completed)
	const sortedRequests = [...requests].sort((a, b) => {
		if (column.id === "completed" || column.id === "cancelled") {
			return getDaysOpen(a.created_at) - getDaysOpen(b.created_at);
		}
		return getDaysOpen(b.created_at) - getDaysOpen(a.created_at);
	});

	return (
		<BlurFade delay={0.3 + columnIndex * 0.1}>
			<div className="flex flex-col min-w-70 sm:min-w-0 snap-start shrink-0 sm:shrink bg-muted/30 rounded-lg">
				{/* Column Header */}
				<div className="flex items-center gap-3 p-4 border-b border-border">
					<div
						className={`w-8 h-8 rounded-lg flex items-center justify-center ${column.colorClass}`}
					>
						{column.icon}
					</div>
					<div className="flex-1">
						<h3 className="font-medium text-foreground">{column.title}</h3>
					</div>
					<span className="px-2 py-0.5 bg-muted rounded-full text-xs font-medium text-muted-foreground">
						{requests.length}
					</span>
				</div>

				{/* Cards Container */}
				<div
					ref={setNodeRef}
					className="flex-1 p-3 space-y-3 overflow-y-auto max-h-[calc(100vh-380px)]"
				>
					<SortableContext
						id={column.id}
						items={sortedRequests.map((r) => r.id)}
						strategy={verticalListSortingStrategy}
					>
						{sortedRequests.map((request, idx) => (
							<BlurFade
								key={request.id}
								delay={0.4 + columnIndex * 0.1 + idx * 0.03}
							>
								<MaintenanceSortableCard
									request={request}
									columnId={column.id}
									onView={onView}
								/>
							</BlurFade>
						))}
					</SortableContext>

					{requests.length === 0 && (
						<div className="text-center py-8">
							<p className="mb-0 text-sm text-muted-foreground">No requests</p>
						</div>
					)}
				</div>
			</div>
		</BlurFade>
	);
}

interface MaintenanceKanbanProps {
	initialRequests: MaintenanceListRow[];
}

export function MaintenanceKanban({ initialRequests }: MaintenanceKanbanProps) {
	const router = useRouter();
	const queryClient = useQueryClient();
	// Optimistic status overrides keyed by request id — applied on top of the
	// prop during an in-flight drag, cleared once the refetch reconciles. The
	// board itself is derived from the filtered `initialRequests` prop so search
	// stays live (no stale local copy of the list).
	const [statusOverrides, setStatusOverrides] = useState<
		Record<string, MaintenanceStatus>
	>({});
	const [activeRequest, setActiveRequest] = useState<MaintenanceListRow | null>(
		null,
	);
	// The request dropped on Completed while its dialog asks for the cost.
	const [completing, setCompleting] = useState<MaintenanceListRow | null>(null);
	const [, startTransition] = useTransition();

	const requests = (initialRequests || []).map((request) => {
		const override = statusOverrides[request.id];
		return override && override !== request.status
			? { ...request, status: override }
			: request;
	});

	const sensors = useSensors(
		useSensor(PointerSensor, {
			activationConstraint: {
				distance: 8, // 8px movement before drag starts
			},
		}),
	);

	// Grid snapping for professional alignment (16px grid)
	const snapToGrid = createSnapModifier(16);

	// Group requests by status
	const requestsByStatus = (requests || []).reduce(
		(acc, request) => {
			const status = request.status as MaintenanceStatus;
			if (status && !acc[status]) acc[status] = [];
			if (status) acc[status].push(request);
			return acc;
		},
		{} as Record<MaintenanceStatus, MaintenanceListRow[]>,
	);

	const clearStatusOverride = (requestId: string) => {
		setStatusOverrides((prev) => {
			if (!(requestId in prev)) return prev;
			const next = { ...prev };
			delete next[requestId];
			return next;
		});
	};

	const handleDragStart = (event: DragStartEvent) => {
		const { active } = event;
		const request = requests.find((r) => r.id === active.id);
		if (request) {
			setActiveRequest(request);
		}
	};

	const handleDragEnd = (event: DragEndEvent) => {
		const { active, over } = event;
		setActiveRequest(null);

		if (!over) return;

		const requestId = active.id as string;
		// Resolve the target status from the droppable/card data — never the raw
		// over.id (a card UUID), which would send a UUID to the status CHECK.
		const newStatus = resolveDropStatus(over.data.current);
		if (!newStatus) return;

		const request = requests.find((r) => r.id === requestId);
		if (!request || request.status === newStatus) return;

		// Optimistic update — pin the new status via the override map (on top of
		// the prop) instead of copying the whole list.
		setStatusOverrides((prev) => ({ ...prev, [requestId]: newStatus }));

		// Completing asks for the cost and a note first; the card waits in the
		// Completed column and goes back if the dialog is cancelled.
		if (newStatus === "completed") {
			setCompleting(request);
			return;
		}

		// API update
		startTransition(async () => {
			try {
				const supabase = createClient();
				const { error } = await supabase
					.from("maintenance_requests")
					.update(maintenanceStatusColumns(newStatus))
					.eq("id", requestId);
				if (error) throw error;

				toast.success(
					`Request moved to ${COLUMNS.find((c) => c.id === newStatus)?.title}`,
				);

				// Refetch the source query so the change persists per the
				// mutation-invalidation rule; the refreshed prop then carries the
				// new status, so we can drop the optimistic override.
				await Promise.all([
					queryClient.invalidateQueries({
						queryKey: maintenanceQueries.lists(),
					}),
					// Stats now come from the get_maintenance_stats RPC (a separate
					// ['maintenance','stats'] query), so lists() no longer refreshes the
					// KPI cards — invalidate it explicitly or a status-changing drag
					// leaves the Open/Completed counts stale.
					queryClient.invalidateQueries({
						queryKey: maintenanceQueries.stats().queryKey,
					}),
					// The move wrote a status-history row for the request's timeline.
					queryClient.invalidateQueries({
						queryKey: maintenanceQueries.statusHistories(),
					}),
					queryClient.invalidateQueries({ queryKey: ownerDashboardKeys.all }),
				]);
				clearStatusOverride(requestId);
			} catch (error) {
				logger.error("Status update failed", {
					action: "handleDragEnd",
					metadata: { requestId, newStatus, error },
				});
				toast.error("Failed to update status");
				// Rollback: dropping the override reverts to the prop's status.
				clearStatusOverride(requestId);
			}
		});
	};

	const handleCompleteClose = async (requestId: string, completed: boolean) => {
		setCompleting(null);
		// The dialog's mutation refreshes the lists; the card keeps its column
		// until the refreshed prop carries the new status.
		if (completed) {
			await queryClient.invalidateQueries({
				queryKey: maintenanceQueries.lists(),
			});
		}
		clearStatusOverride(requestId);
	};

	const handleViewRequest = (id: string) => {
		router.push(`/maintenance/${id}`);
	};

	// Filter out columns with no requests except for the manual-workflow lanes.
	const visibleColumns = COLUMNS.filter((column) => {
		const count = requestsByStatus[column.id]?.length ?? 0;
		// Always show the lanes an owner manually drags between (Open, In Progress,
		// On Hold, Completed) so each stays a drop target even when empty.
		if (["open", "in_progress", "on_hold", "completed"].includes(column.id)) {
			return true;
		}
		// Assigned / Needs Reassignment are vendor-workflow statuses (set via vendor
		// assignment, not manual drag) and Cancelled is a deliberate terminal action;
		// show those only when they hold requests — so no request is ever hidden but
		// the board stays focused on the manual workflow.
		return count > 0;
	});

	return (
		<DndContext
			sensors={sensors}
			collisionDetection={closestCorners}
			onDragStart={handleDragStart}
			onDragEnd={handleDragEnd}
			modifiers={[snapToGrid, restrictToWindowEdges]}
		>
			<div className="flex gap-4 overflow-x-auto snap-x snap-mandatory pb-4 -mx-4 px-4 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
				{visibleColumns.map((column, idx) => (
					<KanbanColumn
						key={column.id}
						column={column}
						requests={requestsByStatus[column.id] || []}
						columnIndex={idx}
						onView={handleViewRequest}
					/>
				))}
			</div>

			<DragOverlay>
				{activeRequest ? (
					<MaintenanceCard request={activeRequest} isDragging />
				) : null}
			</DragOverlay>

			{completing ? (
				<CompleteRequestDialog
					request={completing}
					open
					onClose={(completed) =>
						void handleCompleteClose(completing.id, completed)
					}
				/>
			) : null}
		</DndContext>
	);
}
