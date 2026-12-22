"use client";

import { useState } from "react";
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

	const handleStatusChange = async (newStatus: MaintenanceStatus) => {
		if (newStatus === currentStatus) return;
		if (newStatus === "completed") {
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
				<SelectTrigger className="w-40" aria-label="Change status">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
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
				onClose={(completed) => {
					setCompleting(false);
					if (completed) onSuccess();
				}}
			/>
		</>
	);
}
