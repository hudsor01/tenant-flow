"use client";

/**
 * Completing a maintenance request (LEFT-03): what it cost and a note, both
 * optional. Every place that sets a request to Completed (the detail page's
 * status menu, the board's drag) opens this dialog.
 *
 * The cost is saved as an expense on the request, never on the request
 * itself: a request's spend is its expenses, and every total reads those. The
 * dialog says what is already recorded, so a cost is not entered twice.
 *
 * The request is completed first, then the expense saved. If only the
 * expense fails, the dialog stays and a retry saves the expense alone.
 *
 * The form mounts inside DialogContent, so each opening starts fresh.
 */

import { useQuery } from "@tanstack/react-query";
import { DollarSign } from "lucide-react";
import type { RefObject, SubmitEvent } from "react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { maintenanceQueries } from "#hooks/api/query-keys/maintenance-keys";
import type { MaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { useCreateExpenseMutation } from "#hooks/api/use-expense-mutations";
import { useCompleteMaintenanceRequestMutation } from "#hooks/api/use-maintenance";
import { useLocalToday } from "#hooks/use-local-today";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { formatCurrency } from "#lib/utils/currency";
import { maintenanceCompletionFormSchema } from "#lib/validation/maintenance";
import { expensesTotal } from "./maintenance-utils";

const logger = createLogger({ component: "CompleteRequestDialog" });

export type CompletableRequest = Pick<
	MaintenanceListRow,
	"id" | "title" | "unit_id" | "propertyId" | "vendorName" | "completion_notes"
>;

interface CompleteRequestDialogProps {
	request: CompletableRequest;
	open: boolean;
	/** Closed: `completed` says whether the request was completed first. */
	onClose: (completed: boolean) => void;
	/** Focus target on close when the opener is gone (a menu's option). */
	returnFocusTo?: RefObject<HTMLElement | null>;
}

export function CompleteRequestDialog({
	request,
	open,
	onClose,
	returnFocusTo,
}: CompleteRequestDialogProps) {
	const [busy, setBusy] = useState(false);
	const [completed, setCompleted] = useState(false);

	const close = (done: boolean) => {
		setCompleted(false);
		onClose(done);
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next && !busy) close(completed);
			}}
		>
			<DialogContent {...(returnFocusTo ? { returnFocusTo } : {})}>
				<CompleteRequestForm
					request={request}
					completed={completed}
					onCompleted={() => setCompleted(true)}
					onBusyChange={setBusy}
					onClose={close}
				/>
			</DialogContent>
		</Dialog>
	);
}

/** The line under Cost: where it goes, and what is recorded already. */
function costHelp(vendorName: string | null, recorded: number): string {
	const target = vendorName
		? `Saved as a repair expense paid to ${vendorName}.`
		: "Saved as a repair expense.";
	return recorded > 0
		? `${formatCurrency(recorded)} is already recorded for this request. Enter only what isn't recorded yet. ${target}`
		: target;
}

function CompleteRequestForm({
	request,
	completed,
	onCompleted,
	onBusyChange,
	onClose,
}: {
	request: CompletableRequest;
	completed: boolean;
	onCompleted: () => void;
	onBusyChange: (busy: boolean) => void;
	onClose: (completed: boolean) => void;
}) {
	const today = useLocalToday();
	const completeRequest = useCompleteMaintenanceRequestMutation();
	const createExpense = useCreateExpenseMutation();
	const expensesQuery = useQuery(maintenanceQueries.expenses(request.id));
	const { propertyId } = request;

	const form = useAppForm({
		defaultValues: {
			cost: "",
			completion_notes: request.completion_notes ?? "",
		},
		validators: { onChange: maintenanceCompletionFormSchema },
		onSubmit: async ({ value }) => {
			const cost = value.cost.trim();
			onBusyChange(true);
			try {
				if (!completed) {
					await completeRequest.mutateAsync({
						id: request.id,
						data: {
							status: "completed",
							completed_at: new Date().toISOString(),
							completion_notes: value.completion_notes.trim() || null,
						},
					});
					onCompleted();
				}
				if (cost !== "" && propertyId !== null) {
					await createExpense.mutateAsync({
						amount: cost,
						expense_date: today,
						property_id: propertyId,
						unit_id: request.unit_id,
						category: "repairs",
						// The expense's payee takes 100 characters.
						vendor_name: (request.vendorName ?? "").slice(0, 100),
						description: request.title,
						maintenance_request_id: request.id,
					});
				}
				onClose(true);
			} catch (error) {
				// The failed mutation raised the one error toast; only log here.
				logger.error("Complete maintenance request failed", { error });
			} finally {
				onBusyChange(false);
			}
		},
	});

	const handleSubmit = (event: SubmitEvent) => {
		event.preventDefault();
		void form.handleSubmit();
	};

	return (
		<>
			<DialogHeader>
				<DialogTitle>Complete request</DialogTitle>
				<DialogDescription className="mb-0">
					{completed
						? "The request is completed, but its cost wasn't saved. Try again, or close this and add it under Expenses."
						: `Mark "${request.title}" as completed. Cost and note are optional.`}
				</DialogDescription>
			</DialogHeader>
			{/* noValidate: the browser's own bubbles would pre-empt the inline
			    field messages. */}
			<form onSubmit={handleSubmit} className="space-y-4" noValidate>
				{/* No visible unit row, no property to record an expense on. */}
				{propertyId === null ? null : (
					<form.AppField name="cost">
						{(field) => (
							<field.IconInputField
								label={completed ? "Cost" : "Cost (optional)"}
								icon={DollarSign}
								type="number"
								inputMode="decimal"
								min="0.01"
								step="0.01"
								placeholder="0.00"
								description={costHelp(
									request.vendorName,
									expensesTotal(expensesQuery.data ?? []),
								)}
								autoFocus
							/>
						)}
					</form.AppField>
				)}
				{completed ? null : (
					<form.AppField name="completion_notes">
						{(field) => (
							<field.TextareaField
								label="Note (optional)"
								placeholder="What was done, parts used, warranty details"
								rows={3}
							/>
						)}
					</form.AppField>
				)}
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<DialogFooter>
							<Button
								type="button"
								variant="outline"
								onClick={() => onClose(completed)}
								disabled={isSubmitting}
							>
								{completed ? "Close" : "Cancel"}
							</Button>
							<Button type="submit" disabled={isSubmitting}>
								{isSubmitting
									? "Saving..."
									: completed
										? "Save expense"
										: "Complete request"}
							</Button>
						</DialogFooter>
					)}
				</form.Subscribe>
			</form>
		</>
	);
}
