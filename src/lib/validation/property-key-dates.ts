/**
 * The property key date form (phase 69). The limits match the
 * property_key_dates CHECKs.
 */

import { z } from "zod";
import { parseLocalYmd } from "#lib/formatters/date";
import { dateYearSchema } from "#lib/validation/date-year";

/** What a date can be for, in the order the form offers it. */
export const KEY_DATE_KINDS = [
	"insurance",
	"license",
	"property_tax",
	"inspection",
	"other",
] as const;

/** How often a date repeats, in months; "none" is a one-time date. */
export const KEY_DATE_REPEATS = [
	"none",
	"1",
	"3",
	"6",
	"12",
	"24",
	"36",
] as const;

/** The file choice for a date with no file: a select has no empty value. */
export const NO_DOCUMENT = "none";

export const KEY_DATE_LABEL_MAX = 100;
export const KEY_DATE_NOTES_MAX = 1000;

export const keyDateFormSchema = z
	.object({
		kind: z.enum(KEY_DATE_KINDS, { error: "Choose what it is for." }),
		label: z
			.string()
			.trim()
			.max(KEY_DATE_LABEL_MAX, "Use 100 characters or fewer."),
		due_date: dateYearSchema()
			.refine(
				(value) => parseLocalYmd(value) !== undefined,
				"Choose the due date.",
			)
			.refine(
				(value) => value === "" || value >= "2000-01-01",
				"Enter a year from 2000 to 2100.",
			),
		repeat: z.enum(KEY_DATE_REPEATS, { error: "Choose how often it repeats." }),
		document_id: z.string(),
		notes: z
			.string()
			.trim()
			.max(KEY_DATE_NOTES_MAX, "Use 1,000 characters or fewer."),
	})
	.refine(({ kind, label }) => kind !== "other" || label !== "", {
		path: ["label"],
		error: "Give this date a name.",
	});

export type KeyDateFormValues = z.infer<typeof keyDateFormSchema>;
