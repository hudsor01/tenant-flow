"use client";

import { Camera, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import { Field, FieldLabel } from "#components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Textarea } from "#components/ui/textarea";
import {
	useDeleteInspectionRoom,
	useUpdateInspectionRoom,
} from "#hooks/api/use-inspection-room-mutations";
import { assertNever } from "#lib/assert-never";
import {
	type ConditionRating,
	type InspectionRoom,
	isConditionRating,
} from "#types/sections/inspections";
import { CONDITION_RATING_LABELS, ROOM_TYPE_LABELS } from "./inspection-labels";
import { InspectionPhotoUpload } from "./inspection-photo-upload";

interface InspectionRoomCardProps {
	room: InspectionRoom;
	inspectionId: string;
}

function conditionVariant(
	rating: ConditionRating,
): "success" | "info" | "warning" | "destructive" {
	switch (rating) {
		case "excellent":
			return "success";
		case "good":
			return "info";
		case "fair":
			return "warning";
		case "poor":
			return "destructive";
		case "damaged":
			return "destructive";
		default:
			return assertNever(rating, "conditionVariant");
	}
}

export function InspectionRoomCard({
	room,
	inspectionId,
}: InspectionRoomCardProps) {
	const [isExpanded, setIsExpanded] = useState(true);
	const [notes, setNotes] = useState(room.notes ?? "");
	const [conditionRating, setConditionRating] = useState(room.condition_rating);
	const [showPhotoUpload, setShowPhotoUpload] = useState(false);
	// The trash button only opens the confirmation; the delete runs from its
	// Delete room.
	const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

	const updateRoom = useUpdateInspectionRoom(inspectionId);
	const deleteRoom = useDeleteInspectionRoom(inspectionId);

	function handleConditionChange(value: string) {
		// Select options are statically the five ratings; the guard narrows the
		// `string` event payload to ConditionRating without an `as` cast.
		if (!isConditionRating(value)) return;
		setConditionRating(value);
		updateRoom.mutate({
			roomId: room.id,
			dto: { condition_rating: value },
		});
	}

	function handleNotesBlur() {
		if (notes !== (room.notes ?? "")) {
			updateRoom.mutate({
				roomId: room.id,
				dto: { notes: notes || null },
			});
		}
	}

	function handleConfirmDelete() {
		setConfirmDeleteOpen(false);
		deleteRoom.mutate(room.id);
	}

	const photos = room.photos ?? [];

	return (
		<div className="rounded-lg border bg-card">
			{/* Room header */}
			<div className="flex items-center justify-between p-4">
				<div className="flex items-center gap-3 min-w-0">
					<button
						type="button"
						onClick={() => setIsExpanded((v) => !v)}
						aria-label={isExpanded ? "Collapse room" : "Expand room"}
						className="shrink-0 text-muted-foreground hover:text-foreground transition-colors"
					>
						{isExpanded ? (
							<ChevronUp className="w-4 h-4" />
						) : (
							<ChevronDown className="w-4 h-4" />
						)}
					</button>
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<span className="font-medium text-sm truncate">
								{room.room_name}
							</span>
							<span className="text-xs text-muted-foreground">
								{ROOM_TYPE_LABELS[room.room_type]}
							</span>
						</div>
						<div className="flex items-center gap-2 mt-1">
							<Badge variant={conditionVariant(conditionRating)} size="sm">
								{CONDITION_RATING_LABELS[conditionRating]}
							</Badge>
							{photos.length > 0 && (
								<span className="text-xs text-muted-foreground flex items-center gap-1">
									<Camera className="w-3 h-3" aria-hidden="true" />
									{photos.length}
								</span>
							)}
						</div>
					</div>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onClick={() => setConfirmDeleteOpen(true)}
					disabled={deleteRoom.isPending}
					className="shrink-0 text-muted-foreground hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/10 dark:hover:text-destructive-text"
					aria-label={`Delete room ${room.room_name}`}
				>
					<Trash2 className="w-4 h-4" aria-hidden="true" />
				</Button>
			</div>
			<ConfirmDialog
				open={confirmDeleteOpen}
				onOpenChange={setConfirmDeleteOpen}
				title={`Delete room "${room.room_name}"?`}
				description="This permanently deletes the room with its condition rating, notes and photos. This can't be undone."
				confirmText="Delete room"
				loading={deleteRoom.isPending}
				onConfirm={handleConfirmDelete}
			/>

			{/* Expanded content */}
			{isExpanded && (
				<div className="px-4 pb-4 space-y-4 border-t pt-4">
					{/* Condition rating */}
					<Field>
						<FieldLabel htmlFor={`condition-${room.id}`}>Condition</FieldLabel>
						<Select
							value={conditionRating}
							onValueChange={handleConditionChange}
						>
							<SelectTrigger
								id={`condition-${room.id}`}
								className="w-full max-w-xs"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="excellent">Excellent</SelectItem>
								<SelectItem value="good">Good</SelectItem>
								<SelectItem value="fair">Fair</SelectItem>
								<SelectItem value="poor">Poor</SelectItem>
								<SelectItem value="damaged">Damaged</SelectItem>
							</SelectContent>
						</Select>
					</Field>

					{/* Notes */}
					<Field>
						<FieldLabel htmlFor={`notes-${room.id}`}>Notes</FieldLabel>
						<Textarea
							id={`notes-${room.id}`}
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							onBlur={handleNotesBlur}
							placeholder="Describe the condition, any damage, or items to note..."
							rows={3}
						/>
					</Field>

					{/* Photos */}
					<div className="space-y-3">
						<div className="flex items-center justify-between">
							<span className="text-sm leading-none font-medium">
								Photos ({photos.length})
							</span>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => setShowPhotoUpload((v) => !v)}
								className="min-h-9"
							>
								<Camera className="w-4 h-4 mr-2" aria-hidden="true" />
								{showPhotoUpload ? "Hide Upload" : "Add Photos"}
							</Button>
						</div>

						{/* Existing photos */}
						{photos.length > 0 && (
							<div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
								{photos.map((photo) => (
									<div
										key={photo.id}
										className="aspect-square rounded-md bg-muted overflow-hidden relative"
									>
										{photo.publicUrl ? (
											// Signed URL from the private inspection-photos bucket is
											// cross-origin + short-lived, so next/image can't render it.
											<img
												src={photo.publicUrl}
												alt={photo.file_name}
												className="w-full h-full object-cover"
												loading="lazy"
											/>
										) : (
											<div
												className="flex h-full w-full items-center justify-center text-muted-foreground"
												role="img"
												aria-label={photo.file_name}
											>
												<Camera className="w-5 h-5" aria-hidden="true" />
											</div>
										)}
										{photo.caption && (
											<div className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1">
												<p className="mb-0 text-white text-xs truncate">
													{photo.caption}
												</p>
											</div>
										)}
									</div>
								))}
							</div>
						)}

						{/* Upload area */}
						{showPhotoUpload && (
							<InspectionPhotoUpload
								inspectionId={inspectionId}
								roomId={room.id}
								onUploadComplete={() => setShowPhotoUpload(false)}
							/>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
