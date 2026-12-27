"use client";

/**
 * Emails a tenant from TenantFlow (phase 67, COMMS-02). The send is recorded in
 * the history by the Edge Function; replies go to the owner's own inbox, so
 * there is no conversation here.
 */

import { Loader2, Send } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { PaywallError } from "#hooks/api/query-keys/report-keys";
import { TenantEmailError } from "#hooks/api/query-keys/tenant-communication-keys";
import { useSendTenantEmailMutation } from "#hooks/api/use-tenant-communications";
import { useAppForm } from "#lib/forms/form-hook";
import {
	handleMutationError,
	PAYWALL_BILLING_TOAST,
} from "#lib/mutation-error-handler";
import {
	MESSAGE_MAX,
	SUBJECT_MAX,
	tenantEmailSchema,
} from "#lib/validation/tenant-communications";

interface EmailTenantDialogProps {
	tenantId: string;
	tenantName: string;
	tenantEmail: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

function showSendError(error: unknown): void {
	if (error instanceof PaywallError) {
		const inactive = error.reason === "subscription_inactive";
		toast.error(inactive ? PAYWALL_BILLING_TOAST.title : "Upgrade required", {
			description: inactive
				? "Update your billing to email tenants. You can still log notes and calls."
				: "Emailing tenants is on the Growth and Max plans. You can still log notes and calls.",
			action: {
				label: inactive ? PAYWALL_BILLING_TOAST.action : "Upgrade",
				onClick: () => window.location.assign(error.upgradeUrl),
			},
		});
		return;
	}
	const code = error instanceof TenantEmailError ? error.code : null;
	switch (code) {
		case "no_tenant_email":
			toast.error("This tenant has no working email address", {
				description: "Edit the tenant to add one, then send again.",
			});
			return;
		case "email_suppressed":
			toast.error("Can't email this tenant", {
				description:
					"Email to this address can't be delivered right now. Contact them another way, then log it here.",
			});
			return;
		case "rate_limited":
			toast.error("Daily email limit reached", {
				description: "You can send up to 50 emails a day. Try again tomorrow.",
			});
			return;
		case "not_found":
			toast.error("This tenant was deleted", {
				description: "Your email wasn't sent.",
			});
			return;
		case "email_failed":
			toast.error("The email wasn't sent", {
				description: "Your message is still here. Please try again.",
			});
			return;
		default:
			handleMutationError(error, "Send email");
	}
}

export function EmailTenantDialog({
	open,
	onOpenChange,
	...form
}: EmailTenantDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent onInteractOutside={(event) => event.preventDefault()}>
				<EmailForm {...form} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function EmailForm({
	tenantId,
	tenantName,
	tenantEmail,
	onClose,
}: Omit<EmailTenantDialogProps, "open" | "onOpenChange"> & {
	onClose: () => void;
}) {
	const send = useSendTenantEmailMutation();
	// One id per message. It changes only once the server has answered that this
	// one was not sent; after a lost answer the same id goes again, and the
	// server refuses it if the first request got through.
	const messageId = useRef<string | null>(null);

	const form = useAppForm({
		defaultValues: { subject: "", message: "" },
		validators: { onSubmit: tenantEmailSchema },
		onSubmit: async ({ value }) => {
			const parsed = tenantEmailSchema.safeParse(value);
			if (!parsed.success) return;
			messageId.current ??= crypto.randomUUID();
			try {
				await send.mutateAsync({
					messageId: messageId.current,
					tenantId,
					...parsed.data,
				});
				toast.success(`Email sent to ${tenantName}`);
				onClose();
			} catch (error) {
				if (error instanceof TenantEmailError) {
					if (error.code === "already_sent") {
						toast.info("This email is already in the history", {
							description: "Check its status there before sending again.",
						});
						onClose();
						return;
					}
					if (error.code !== null) messageId.current = null;
				}
				showSendError(error);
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
				<DialogTitle>Email {tenantName}</DialogTitle>
				<DialogDescription className="mb-0 wrap-anywhere">
					Goes to {tenantEmail}. Replies come to your own email, and a copy is
					saved in the history.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4 space-y-4">
					<form.AppField name="subject">
						{(field) => (
							<field.TextField label="Subject" maxLength={SUBJECT_MAX} />
						)}
					</form.AppField>
					<form.AppField name="message">
						{(field) => (
							<field.TextareaField
								label="Message"
								maxLength={MESSAGE_MAX}
								rows={8}
								className="min-h-40"
							/>
						)}
					</form.AppField>
				</div>
			</DialogBody>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={onClose}
							disabled={isSubmitting}
						>
							Cancel
						</Button>
						<Button type="submit" disabled={isSubmitting}>
							{isSubmitting ? (
								<Loader2 aria-hidden="true" className="size-4 animate-spin" />
							) : (
								<Send aria-hidden="true" className="size-4" />
							)}
							{isSubmitting ? "Sending..." : "Send email"}
						</Button>
					</DialogFooter>
				)}
			</form.Subscribe>
		</form>
	);
}
