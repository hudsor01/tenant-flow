"use client";

import { Lock, Mail } from "lucide-react";
import { withForm } from "#lib/forms/form-hook";
import { PASSWORD_HINT } from "#lib/validation/auth";
import { subscribeFormOptions } from "./owner-subscribe-form-options";

/**
 * Signup fields for the owner subscribe dialog. `withForm` injects a fully
 * typed `form` from the shared `subscribeFormOptions` — no hand-rolled form
 * type, no per-field annotations.
 */
export const SubscribeFormFields = withForm({
	...subscribeFormOptions,
	props: { isSubmitting: false },
	render: function SubscribeFormFields({ form, isSubmitting }) {
		return (
			<>
				<form.AppField name="email">
					{(field) => (
						<field.IconInputField
							label="Email"
							icon={Mail}
							type="email"
							placeholder="you@example.com"
							autoComplete="email"
							disabled={isSubmitting}
						/>
					)}
				</form.AppField>
				<form.AppField name="password">
					{(field) => (
						<field.IconInputField
							label="Password"
							icon={Lock}
							type="password"
							placeholder="Create a password"
							description={PASSWORD_HINT}
							autoComplete="new-password"
							disabled={isSubmitting}
						/>
					)}
				</form.AppField>
			</>
		);
	},
});
