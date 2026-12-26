/**
 * Refusals the person caused and the form explains: nothing in the app
 * failed, so they are logged as warnings and open no Sentry issue.
 */

import { isPersonCausedAuthRefusal } from "#lib/supabase/auth-refusal";

/**
 * A refusal the app raises for the person to act on (a wrong current password,
 * a plan limit), with the message to show them.
 */
export class ExpectedRefusalError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ExpectedRefusalError";
	}
}

/**
 * True for an ExpectedRefusalError or a Supabase Auth refusal the person
 * caused (`isPersonCausedAuthRefusal`).
 */
export function isExpectedRefusal(error: unknown): boolean {
	return (
		error instanceof ExpectedRefusalError || isPersonCausedAuthRefusal(error)
	);
}
