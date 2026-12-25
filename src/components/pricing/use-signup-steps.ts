"use client";

import { useEffect, useRef } from "react";
import { track } from "#lib/analytics/track";
import { PASSWORD_RULES, signupFormSchema } from "#lib/validation/auth";
import type { LoginCredentials } from "#types/auth";

/**
 * Where a visitor stops in the sign-up form (CAMP-05). Each step they reach is
 * recorded once per opening, a refused or failed attempt every time, and
 * leaving the form (closed, or the page left with it open) once, with the last
 * thing they did. What they type is never sent: an unfinished form is described
 * by the names of the parts it still needs.
 */

type SignupField = keyof LoginCredentials;

/** The parts an attempt still needs, by name; empty when it can be sent. */
function missingParts({ email, password }: LoginCredentials): string {
	const parts = PASSWORD_RULES.filter((rule) => !rule.test(password)).map(
		(rule) => rule.label,
	);
	if (!signupFormSchema.shape.email.safeParse(email).success)
		parts.unshift("Email");
	return parts.join(",");
}

/** An error's own code, such as "weak_password"; never its message. */
function failureReason(error: unknown): string {
	const code =
		typeof error === "object" && error !== null && "code" in error
			? error.code
			: null;
	return typeof code === "string" && code ? code.slice(0, 60) : "unknown";
}

interface Opening {
	typed: Set<SignupField>;
	/** The last thing the visitor did, for the event that says they left. */
	step: string;
	missing: string;
	/** Nothing more to say about leaving: they signed up, or it was said. */
	ended: boolean;
}

const newOpening = (): Opening => ({
	typed: new Set(),
	step: "opened",
	missing: "",
	ended: false,
});

export function useSignupSteps(open: boolean, planName: string | undefined) {
	const opening = useRef<Opening>(newOpening());
	const plan = planName ?? "none";

	useEffect(() => {
		if (!open) return;
		opening.current = newOpening();
		track({ name: "signup_started", props: { plan } });
		const left = () => {
			const { ended, step, missing } = opening.current;
			if (ended) return;
			opening.current.ended = true;
			track({ name: "signup_closed", props: { plan, step, missing } });
		};
		window.addEventListener("pagehide", left);
		return () => {
			window.removeEventListener("pagehide", left);
			left();
		};
	}, [open, plan]);

	return {
		typed(field: SignupField, values: LoginCredentials) {
			const now = opening.current;
			now.step = field;
			now.missing = missingParts(values);
			if (now.typed.has(field)) return;
			now.typed.add(field);
			track({
				name:
					field === "email" ? "signup_email_typed" : "signup_password_typed",
				props: { plan },
			});
		},
		/** The button was pressed; says so only when the form will refuse it. */
		pressed(values: LoginCredentials) {
			const missing = missingParts(values);
			if (!missing) return;
			opening.current.step = "refused";
			opening.current.missing = missing;
			track({ name: "signup_refused", props: { plan, missing } });
		},
		submitted() {
			opening.current.step = "submitted";
			opening.current.missing = "";
			track({ name: "signup_submitted", props: { plan } });
		},
		failed(error: unknown) {
			opening.current.step = "failed";
			track({
				name: "signup_failed",
				props: { plan, reason: failureReason(error) },
			});
		},
		completed(confirmed: boolean) {
			opening.current.ended = true;
			track({ name: "signup_completed", props: { plan, confirmed } });
		},
	};
}
