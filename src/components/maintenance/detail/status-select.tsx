"use client";

import { useRef, useState } from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { useMaintenanceRequestUpdateMutation } from "#hooks/api/use-maintenance";
import { createLogger } from "#lib/frontend-logger";
import type { MaintenanceStatus } from "#types/core";
import {
	type CompletableRequest,
	CompleteRequestDialog,
} from "./complete-request-dialog";

const logger = createLogger({ component: "StatusSelect" });

interface StatusSelectProps {
	currentStatus: MaintenanceStatus;
	request: CompletableRequest;
	onSuccess: () => void;
}

export function StatusSelect({
	currentStatus,
	request,
	onSuccess,
}: StatusSelectProps) {
	const updateMutation = useMaintenanceRequestUpdateMutation();
	const [completing, setCompleting] = useState(false);
	const triggerRef = useRef<HTMLButtonElement>(null);
	// Picking Completed opens the dialog as the menu closes: the menu must not
	// take focus back to its trigger, behind the open dialog.
	const openingDialogRef = useRef(false);

	const handleStatusChange = async (newStatus: MaintenanceStatus) => {
		if (newStatus === currentStatus) return;
		if (newStatus === "completed") {
			openingDialogRef.current = true;
			setCompleting(true);
			return;
		}

		try {
			await updateMutation.mutateAsync({
				id: request.id,
				data: { status: newStatus },
			});
			onSuccess();
		} catch (error) {
			logger.error("Failed to update status", { error });
		}
	};

	return (
		<>
			<Select
				value={currentStatus}
				onValueChange={(v) => handleStatusChange(v as MaintenanceStatus)}
			>
				<SelectTrigger
					ref={triggerRef}
					className="w-40"
					aria-label="Change status"
				>
					<SelectValue />
				</SelectTrigger>
				<SelectContent
					// Enter on Completed opens the dialog and focuses its cost while
					// the key is still down: unprevented, the same press submits it.
					onKeyDown={(event) => {
						if (event.key === "Enter") event.preventDefault();
					}}
					onCloseAutoFocus={(event) => {
						if (openingDialogRef.current) event.preventDefault();
						openingDialogRef.current = false;
					}}
				>
					<SelectItem value="open">Open</SelectItem>
					<SelectItem value="assigned">Assigned</SelectItem>
					<SelectItem value="in_progress">In Progress</SelectItem>
					<SelectItem value="needs_reassignment">Needs Reassignment</SelectItem>
					<SelectItem value="on_hold">On Hold</SelectItem>
					<SelectItem value="completed">Completed</SelectItem>
					<SelectItem value="cancelled">Cancelled</SelectItem>
				</SelectContent>
			</Select>
			<CompleteRequestDialog
				request={request}
				open={completing}
				returnFocusTo={triggerRef}
				onClose={(completed) => {
					setCompleting(false);
					if (completed) onSuccess();
				}}
			/>
		</>
	);
}
