/**
 * One receipt split across properties (phase 77): the receipt's total and
 * what it was for, once, and a part for each property. The parts add up to the
 * total, compared in whole cents. Each part is saved as its own expense.
 */
import { z } from "zod";
import { formatCurrency } from "#lib/utils/currency";
import {
	requiredCentsAmountStringSchema,
	requiredUuidSelectionSchema,
	uuidSchema,
} from "./common";
import { makeExpenseFormSchema } from "./expenses";

const MIN_PARTS = 2;
/** The most parts one receipt takes, and the form offers. */
export const MAX_SPLIT_PARTS = 25;

const splitPartSchema = z.object({
	property_id: requiredUuidSelectionSchema("Choose a property"),
	unit_id: uuidSchema.nullable(),
	amount: requiredCentsAmountStringSchema("Enter the amount"),
});

export type ExpenseSplitPart = z.input<typeof splitPartSchema>;

/** Dollars, as a form's string holds them, in whole cents. */
function toCents(amount: string): number {
	return Math.round(Number(amount) * 100);
}

/**
 * What the parts leave of the total, in dollars: below zero when they pass
 * it. Null while the total is no amount yet. A part with none counts as $0.
 */
export function splitRemainder(
	total: string,
	parts: ReadonlyArray<Pick<ExpenseSplitPart, "amount">>,
): number | null {
	const cents = toCents(total);
	if (!Number.isFinite(cents) || cents <= 0) return null;
	const taken = parts.reduce((sum, part) => {
		const amount = toCents(part.amount);
		return Number.isFinite(amount) ? sum + amount : sum;
	}, 0);
	return (cents - taken) / 100;
}

/**
 * The total in equal parts, the odd cents on the first ones: $100.00 three
 * ways is 33.34, 33.33 and 33.33. Null when it can't be split so: no total
 * yet, or fewer cents than parts.
 */
export function splitEvenly(total: string, count: number): string[] | null {
	const cents = toCents(total);
	if (!Number.isFinite(cents) || cents < count) return null;
	const each = Math.floor(cents / count);
	const odd = cents - each * count;
	return Array.from({ length: count }, (_, index) =>
		((each + (index < odd ? 1 : 0)) / 100).toFixed(2),
	);
}

export const expenseSplitSchema = makeExpenseFormSchema()
	.omit({ property_id: true, unit_id: true })
	.extend({
		parts: z
			.array(splitPartSchema)
			.min(MIN_PARTS, "Split the receipt into at least two parts")
			.max(
				MAX_SPLIT_PARTS,
				`Split the receipt into ${MAX_SPLIT_PARTS} parts or fewer`,
			),
	})
	.superRefine((values, ctx) => {
		const seen = new Set<string>();
		values.parts.forEach((part, index) => {
			const place = `${part.property_id}/${part.unit_id ?? ""}`;
			if (seen.has(place)) {
				ctx.addIssue({
					code: "custom",
					path: ["parts", index, "property_id"],
					message: "This property and unit already have a part",
				});
			}
			seen.add(place);
		});
		const left = splitRemainder(values.amount, values.parts);
		if (left !== null && left !== 0) {
			ctx.addIssue({
				code: "custom",
				path: ["parts"],
				message:
					left > 0
						? `The parts must add up to the total. ${formatCurrency(left)} is left to split.`
						: `The parts must add up to the total. They are ${formatCurrency(-left)} over it.`,
			});
		}
	});
