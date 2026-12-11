/**
 * The one input check a mutationFn runs before it writes: parse `input`
 * with `schema`, or throw an Error whose message joins every issue's
 * message. The forms validate first, so the messages are the forms' own
 * copy, shown through the sanitized toast if a value slips past them.
 */
import type { z } from "zod";

export function parseInput<S extends z.ZodType>(
	schema: S,
	input: unknown,
): z.infer<S> {
	const parsed = schema.safeParse(input);
	if (!parsed.success) {
		throw new Error(
			parsed.error.issues.map((issue) => issue.message).join(" "),
		);
	}
	return parsed.data;
}
