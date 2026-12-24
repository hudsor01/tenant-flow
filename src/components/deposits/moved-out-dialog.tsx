"use client";

/**
 * Saves the day the tenant moved out, on its own: a deposit kept in full has
 * no return to record it with (66.6-CONTEXT D-10).
 */

import { CalendarCheck } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import {
	LedgerDateField,
	receivedDateSchema,
} from "#components/ledger/ledger-date-field";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { useSetMovedOutMutation } from "#hooks/api/use-deposits";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { DepositFormFooter } from "./deposit-form-footer";

const logger = createLogger({ component: "MovedOutDialog" });

const movedOutFormSchema = z.object({
	movedOutOn: receivedDateSchema("Choose the day the tenant moved out."),
});

interface MovedOutDialogProps {
	leaseId: string;
	movedOutOn: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function MovedOutDialog({
	open,
	onOpenChange,
	...form
}: MovedOutDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<MovedOutForm {...form} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function MovedOutForm({
	leaseId,
	movedOutOn,
	onClose,
}: Pick<MovedOutDialogProps, "leaseId" | "movedOutOn"> & {
	onClose: () => void;
}) {
	const setMovedOut = useSetMovedOutMutation(leaseId);
	const [initialValues] = useState(() => ({ movedOutOn }));
	const form = useAppForm({
		defaultValues: initialValues,
		validators: { onChange: movedOutFormSchema },
		onSubmit: async ({ value }) => {
			try {
				await setMovedOut.mutateAsync({ leaseId, ...value });
				onClose();
			} catch (error) {
				logger.error("Save move-out day failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<DialogHeader>
				<DialogTitle>Move-out day</DialogTitle>
				<DialogDescription className="mb-0">
					The day the tenant moved out and gave the unit back.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4">
					<form.AppField name="movedOutOn">
						{() => <LedgerDateField label="Day the tenant moved out" />}
					</form.AppField>
				</div>
			</DialogBody>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<DepositFormFooter
						icon={CalendarCheck}
						label="Save day"
						isSubmitting={isSubmitting}
						onCancel={onClose}
					/>
				)}
			</form.Subscribe>
		</form>
	);
}
