"use client";

/** Logs a call, a visit or a note on a tenant (phase 67, COMMS-01). */

import { format } from "date-fns";
import { Plus } from "lucide-react";
import { useState } from "react";
import { DepositFormFooter } from "#components/deposits/deposit-form-footer";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { useLogCommunicationMutation } from "#hooks/api/use-tenant-communications";
import { formatLocalYmd } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	LOGGED_CHANNELS,
	localMoment,
	logCommunicationSchema,
	MESSAGE_MAX,
} from "#lib/validation/tenant-communications";
import { CHANNEL_LABELS } from "./communication-labels";

const logger = createLogger({ component: "LogCommunicationDialog" });

const CHANNEL_OPTIONS = LOGGED_CHANNELS.map((value) => ({
	value,
	label: CHANNEL_LABELS[value],
}));

interface LogCommunicationDialogProps {
	tenantId: string;
	tenantName: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function LogCommunicationDialog({
	open,
	onOpenChange,
	...form
}: LogCommunicationDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent onInteractOutside={(event) => event.preventDefault()}>
				<LogForm {...form} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function LogForm({
	tenantId,
	tenantName,
	onClose,
}: Pick<LogCommunicationDialogProps, "tenantId" | "tenantName"> & {
	onClose: () => void;
}) {
	const log = useLogCommunicationMutation();
	const [initialValues] = useState(() => {
		const now = new Date();
		return {
			channel: "call" as string,
			date: formatLocalYmd(now),
			time: format(now, "HH:mm"),
			body: "",
		};
	});
	const form = useAppForm({
		defaultValues: initialValues,
		validators: { onSubmit: logCommunicationSchema },
		onSubmit: async ({ value }) => {
			const parsed = logCommunicationSchema.safeParse(value);
			if (!parsed.success) return;
			const { channel, date, time, body } = parsed.data;
			try {
				await log.mutateAsync({
					tenantId,
					channel,
					occurredAt: localMoment(date, time).toISOString(),
					body,
				});
				onClose();
			} catch (error) {
				logger.error("Log communication failed", {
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
				<DialogTitle>Log a call or note</DialogTitle>
				<DialogDescription className="mb-0">
					Keep a record of a conversation with {tenantName}. Only you can see
					it.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4 space-y-4">
					<form.AppField name="channel">
						{(field) => (
							<field.SelectField label="Type" options={CHANNEL_OPTIONS} />
						)}
					</form.AppField>
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<form.AppField name="date">
							{(field) => <field.DateField label="Date" />}
						</form.AppField>
						<form.AppField name="time">
							{(field) => <field.TextField label="Time" type="time" />}
						</form.AppField>
					</div>
					<form.AppField name="body">
						{(field) => (
							<field.TextareaField
								label="What was said or what happened"
								maxLength={MESSAGE_MAX}
								rows={5}
								className="min-h-28"
							/>
						)}
					</form.AppField>
				</div>
			</DialogBody>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<DepositFormFooter
						icon={Plus}
						label="Add to history"
						isSubmitting={isSubmitting}
						onCancel={onClose}
					/>
				)}
			</form.Subscribe>
		</form>
	);
}
