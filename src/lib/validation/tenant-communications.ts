/**
 * The tenant communication log's forms (phase 67). The limits match the
 * tenant_communications CHECKs and the send-tenant-email Edge Function.
 */

import { z } from "zod";
import { formatLocalYmd } from "#lib/formatters/date";
import { dateYearSchema } from "#lib/validation/date-year";

/** What an owner can log by hand, in the order the form offers it. */
export const LOGGED_CHANNELS = [
	"call",
	"text",
	"in_person",
	"email",
	"letter",
	"note",
] as const;

export const MESSAGE_MAX = 5000;
export const SUBJECT_MAX = 150;

/** The moment a local date and time name. */
export function localMoment(date: string, time: string): Date {
	return new Date(`${date}T${time}`);
}

export const logCommunicationSchema = z
	.object({
		channel: z.enum(LOGGED_CHANNELS, { error: "Choose what kind it was." }),
		date: dateYearSchema()
			.regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date.")
			.refine(
				(value) => value <= formatLocalYmd(new Date()),
				"Choose today or an earlier date.",
			),
		time: z.string().regex(/^\d{2}:\d{2}/, "Enter the time."),
		body: z
			.string()
			.trim()
			.min(1, "Write what was said or what happened.")
			.max(MESSAGE_MAX, "Use 5,000 characters or fewer."),
	})
	.refine(
		({ date, time }) => !(localMoment(date, time).getTime() > Date.now()),
		{ path: ["time"], error: "Choose a time that has passed." },
	);

export const tenantEmailSchema = z.object({
	subject: z
		.string()
		.trim()
		.min(1, "Add a subject.")
		.max(SUBJECT_MAX, "Use 150 characters or fewer."),
	message: z
		.string()
		.trim()
		.min(1, "Write your message.")
		.max(MESSAGE_MAX, "Use 5,000 characters or fewer."),
});
