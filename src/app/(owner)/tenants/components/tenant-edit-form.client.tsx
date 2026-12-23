"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { Mail, Phone, Save, User } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ChangeEvent, SubmitEvent } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { InputGroup, InputGroupInput } from "#components/ui/input-group";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { useUpdateTenantMutation } from "#hooks/api/use-tenant-mutations";
import { useIsClient } from "#hooks/use-is-client";
import { phoneInputValue } from "#lib/formatters/phone";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { tenantEditSchema } from "#lib/validation/tenants";
import { TenantEditFormSkeleton } from "./tenant-edit-form-skeleton";

const logger = createLogger({ component: "TenantEditForm" });

export interface TenantEditFormProps {
	id: string;
	/**
	 * Replaces the default after a save, opening the tenant's page. The route
	 * modal passes one that closes it: a push leaves the modal's slot as it is,
	 * so the dialog stayed open over the page it opened (UX-9).
	 */
	onSuccess?: () => void;
}

export function TenantEditForm(props: TenantEditFormProps) {
	// Owner data loads in the browser only: rendered on the server, the
	// suspense query below would run there without a session (useIsClient).
	const isClient = useIsClient();
	if (!isClient) return <TenantEditFormSkeleton />;
	return <TenantEditFormContent {...props} />;
}

function TenantEditFormContent({ id, onSuccess }: TenantEditFormProps) {
	const { data: tenant } = useSuspenseQuery(tenantQueries.detail(id));
	const router = useRouter();
	const updateMutation = useUpdateTenantMutation();

	const form = useAppForm({
		defaultValues: {
			first_name: tenant?.first_name || "",
			last_name: tenant?.last_name || "",
			email: tenant?.email || "",
			phone: phoneInputValue(tenant?.phone),
			emergency_contact_name: tenant?.emergency_contact_name || "",
			emergency_contact_phone: phoneInputValue(tenant?.emergency_contact_phone),
			emergency_contact_relationship:
				tenant?.emergency_contact_relationship || "",
		},
		onSubmit: async ({ value }) => {
			try {
				const firstName = value.first_name.trim();
				const lastName = value.last_name.trim();
				const updateData = {
					first_name: firstName,
					last_name: lastName,
					// The display name, kept in step as the add-tenant form writes it.
					name: `${firstName} ${lastName}`,
					email: value.email.trim() || null,
					// null clears the column; "" would be stored as a phone number.
					phone: value.phone ? value.phone : null,
					emergency_contact_name: value.emergency_contact_name,
					emergency_contact_phone: value.emergency_contact_phone,
					emergency_contact_relationship: value.emergency_contact_relationship,
				};
				await updateMutation.mutateAsync({ id, data: updateData });
				// FORMFIX-08: useUpdateTenantMutation's createMutationCallbacks fires the
				// single success toast; no form-level duplicate.
				if (onSuccess) {
					onSuccess();
				} else {
					router.push(`/tenants/${id}`);
				}
			} catch (error) {
				// FORMFIX-08: the mutation's onError surfaces the single error toast; only log.
				logger.error("Update tenant failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
		validators: { onChange: tenantEditSchema },
	});

	const handleSubmit = (e: SubmitEvent) => {
		e.preventDefault();
		form.handleSubmit();
	};

	return (
		<form onSubmit={handleSubmit} noValidate className="space-y-6">
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<form.AppField name="first_name">
					{(field) => (
						<field.IconInputField
							label="First Name *"
							autoFocus
							autoComplete="off"
							icon={User}
							placeholder="John"
						/>
					)}
				</form.AppField>
				<form.AppField name="last_name">
					{(field) => (
						<field.IconInputField
							label="Last Name *"
							autoComplete="off"
							icon={User}
							placeholder="Smith"
						/>
					)}
				</form.AppField>
			</div>

			<form.AppField name="email">
				{(field) => (
					<field.IconInputField
						label="Email Address (Optional)"
						icon={Mail}
						type="email"
						autoComplete="off"
						placeholder="john.smith@example.com"
					/>
				)}
			</form.AppField>

			<form.AppField name="phone">
				{(field) => (
					<field.IconInputField
						label="Phone Number (Optional)"
						icon={Phone}
						type="tel"
						autoComplete="off"
						placeholder="(555) 123-4567"
					/>
				)}
			</form.AppField>

			<div className="typography-large border-t pt-6">Emergency Contact</div>

			<form.AppField name="emergency_contact_name">
				{(field) => (
					<field.IconInputField
						label="Emergency Contact Name"
						icon={User}
						placeholder="John Doe"
					/>
				)}
			</form.AppField>

			<form.AppField name="emergency_contact_phone">
				{(field) => (
					<field.IconInputField
						label="Emergency Contact Phone"
						icon={Phone}
						type="tel"
						placeholder="(555) 123-4567"
					/>
				)}
			</form.AppField>

			{/* Relationship has no leading icon — InputGroup kept inline. */}
			<form.AppField name="emergency_contact_relationship">
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid}>
							<FieldLabel htmlFor="emergency_contact_relationship">
								Relationship
							</FieldLabel>
							<InputGroup>
								<InputGroupInput
									id="emergency_contact_relationship"
									value={field.state.value}
									onChange={(e: ChangeEvent<HTMLInputElement>) =>
										field.handleChange(e.target.value)
									}
									onBlur={field.handleBlur}
									placeholder="e.g., Mother, Spouse, Friend"
									aria-invalid={isInvalid}
								/>
							</InputGroup>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.AppField>
			{/* The page or dialog draws the title (FormPage / RouteModal, QA
			    2026-11-29 F12), so the form renders fields and actions only. */}
			<div className="flex justify-end gap-4 border-t pt-6">
				<Button type="button" variant="outline" onClick={() => router.back()}>
					Cancel
				</Button>
				<Button
					type="submit"
					disabled={updateMutation.isPending}
					className="flex items-center gap-2"
				>
					<Save className="size-4" />
					{updateMutation.isPending ? "Saving..." : "Save Changes"}
				</Button>
			</div>
		</form>
	);
}
