"use client";

import { Calendar } from "lucide-react";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "#components/ui/dialog";
import { useMaintenanceRequestUpdateMutation } from "#hooks/api/use-maintenance";
import { formatLocalYmd } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { scheduledDateFieldSchema } from "#lib/validation/maintenance";

const logger = createLogger({ component: "ScheduleDialog" });

interface ScheduleDialogProps {
	maintenanceId: string;
	currentDate?: string | null | undefined;
	onSuccess: () => void;
}

export function ScheduleDialog({
	maintenanceId,
	currentDate,
	onSuccess,
}: ScheduleDialogProps) {
	const [open, setOpen] = useState(false);
	const updateMutation = useMaintenanceRequestUpdateMutation();
	const form = useAppForm({
		defaultValues: {
			scheduled_date: currentDate
				? (new Date(currentDate).toISOString().split("T")[0] ?? "")
				: "",
		},
		// The field validator has passed by the time this runs: a missing or past
		// date shows inline under the field (A-04) instead of as a toast.
		onSubmit: async ({ value }) => {
			try {
				await updateMutation.mutateAsync({
					id: maintenanceId,
					data: { scheduled_date: value.scheduled_date },
				});
				setOpen(false);
				onSuccess();
			} catch (error) {
				logger.error("Failed to schedule work", { error });
			}
		},
	});

	const handleSubmit = (e: SubmitEvent) => {
		e.preventDefault();
		form.handleSubmit();
	};

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				<Button variant="outline" size="sm" className="gap-1.5">
					<Calendar className="size-4" />
					{currentDate ? "Reschedule" : "Schedule"}
				</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Schedule Work</DialogTitle>
					<DialogDescription className="mb-0">
						Select a date to schedule this maintenance work.
					</DialogDescription>
				</DialogHeader>
				{/* noValidate: the browser's own bubble would pre-empt the inline
				    field message. */}
				<form onSubmit={handleSubmit} className="space-y-4" noValidate>
					<form.AppField
						name="scheduled_date"
						validators={{ onChange: scheduledDateFieldSchema }}
					>
						{(field) => (
							<field.TextField
								id="schedule_date"
								label="Date *"
								type="date"
								min={formatLocalYmd(new Date())}
							/>
						)}
					</form.AppField>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => setOpen(false)}
						>
							Cancel
						</Button>
						<Button type="submit" disabled={updateMutation.isPending}>
							{updateMutation.isPending ? "Saving..." : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
