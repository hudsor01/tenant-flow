"use client";

/**
 * A receipt's parts in the expense dialog (phase 77): the property, unit and
 * amount of each, and what is left of the total. They replace the one Property
 * and Unit while "Split between properties" is on.
 */

import { useQuery } from "@tanstack/react-query";
import { DollarSign, Plus, X } from "lucide-react";
import { useId, useRef } from "react";
import { z } from "zod";
import { Button } from "#components/ui/button";
import { Field, FieldError } from "#components/ui/field";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { IconInputField } from "#lib/forms/fields/icon-input-field";
import { withForm } from "#lib/forms/form-hook";
import { formatCurrency } from "#lib/utils/currency";
import {
	type ExpenseSplitPart,
	MAX_SPLIT_PARTS,
	splitEvenly,
	splitRemainder,
} from "#lib/validation/expense-split";
import type { ExpenseDialogValues } from "./expense-dialog-form";
import {
	ExpensePropertySelect,
	ExpenseUnitSelect,
	expenseUnitChoices,
} from "./expense-form-fields";

type PropertyOption = { id: string; name: string };

function emptyPart(propertyId = ""): ExpenseSplitPart {
	return { property_id: propertyId, unit_id: null, amount: "" };
}

/**
 * The two parts a split starts with: the property already chosen, and the
 * owner's other one when they have only two.
 */
export function startingParts(
	chosen: Pick<ExpenseSplitPart, "property_id" | "unit_id">,
	properties: readonly PropertyOption[],
): ExpenseSplitPart[] {
	const others = properties.filter(({ id }) => id !== chosen.property_id);
	return [
		{ ...chosen, amount: "" },
		emptyPart(others.length === 1 ? others[0]?.id : undefined),
	];
}

/** What is left of the total, said again as each amount changes. */
function remainderText(
	total: string,
	parts: readonly ExpenseSplitPart[],
): string {
	const left = splitRemainder(total, parts);
	if (left === null) return "Enter the receipt total above to split it.";
	if (left > 0) return `${formatCurrency(left)} left to split`;
	if (left < 0) return `${formatCurrency(-left)} over the total`;
	return `The parts add up to ${formatCurrency(Number(total))}`;
}

/** A part's unit, from its own property's units. */
function SplitPartUnit({ propertyId }: { propertyId: string }) {
	const unitsQuery = useQuery({
		...unitQueries.byProperty(propertyId),
		enabled: propertyId !== "",
	});
	const { unitsPending, unitOptions } = expenseUnitChoices(unitsQuery, null);
	return (
		<ExpenseUnitSelect
			units={unitOptions}
			disabled={propertyId === ""}
			isLoading={unitsPending}
		/>
	);
}

export const ExpenseSplitFields = withForm({
	defaultValues: {} as ExpenseDialogValues,
	validators: { onChange: z.custom<ExpenseDialogValues>() },
	props: {
		properties: [] as readonly PropertyOption[],
		isLoading: false,
		loadFailed: false,
	},
	render: function ExpenseSplitFields({
		form,
		properties,
		isLoading,
		loadFailed,
	}) {
		const partsId = useId();
		const addRef = useRef<HTMLButtonElement>(null);
		return (
			<form.AppField name="parts" mode="array">
				{(partsField) => (
					<div className="space-y-4 rounded-lg border border-border p-4">
						{partsField.state.value.map((_, index) => (
							// Every field is controlled, so a part is its position.
							<fieldset
								key={`part-${index + 1}`}
								aria-labelledby={`${partsId}-${index}`}
								className="min-w-0 space-y-4 not-first:border-t not-first:border-border not-first:pt-4"
							>
								<div className="flex items-center justify-between">
									<span
										id={`${partsId}-${index}`}
										className="text-sm font-medium"
									>
										{`Part ${index + 1}`}
									</span>
									{partsField.state.value.length > 2 ? (
										<Button
											type="button"
											variant="ghost"
											size="icon"
											aria-label={`Remove part ${index + 1}`}
											onClick={() => {
												partsField.removeValue(index);
												addRef.current?.focus();
											}}
										>
											<X aria-hidden="true" className="size-4" />
										</Button>
									) : null}
								</div>
								<form.AppField
									name={`parts[${index}].property_id`}
									listeners={{
										// Another property's units are not this one's.
										onChange: () =>
											form.setFieldValue(`parts[${index}].unit_id`, null),
									}}
								>
									{() => (
										<ExpensePropertySelect
											properties={properties}
											isLoading={isLoading}
											loadFailed={loadFailed}
										/>
									)}
								</form.AppField>
								<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
									<form.AppField name={`parts[${index}].unit_id`}>
										{() => (
											<form.Subscribe
												selector={(state) =>
													state.values.parts[index]?.property_id ?? ""
												}
											>
												{(propertyId) => (
													<SplitPartUnit propertyId={propertyId} />
												)}
											</form.Subscribe>
										)}
									</form.AppField>
									<form.AppField name={`parts[${index}].amount`}>
										{() => (
											<IconInputField
												label="Amount"
												icon={DollarSign}
												type="number"
												inputMode="decimal"
												min="0.01"
												step="0.01"
												placeholder="0.00"
											/>
										)}
									</form.AppField>
								</div>
							</fieldset>
						))}
						<form.Subscribe
							selector={(state) => ({
								total: state.values.amount,
								parts: state.values.parts,
								saveTried: state.submissionAttempts > 0,
							})}
						>
							{({ total, parts, saveTried }) => {
								const even = splitEvenly(total, parts.length);
								// Adding a part touches the field, so only a refused save turns
								// what is left into an error.
								const refused =
									saveTried && partsField.state.meta.errors.length > 0;
								return (
									<>
										<div className="flex flex-wrap gap-2">
											<Button
												ref={addRef}
												type="button"
												variant="outline"
												disabled={parts.length >= MAX_SPLIT_PARTS}
												onClick={() => partsField.pushValue(emptyPart())}
											>
												<Plus aria-hidden="true" className="size-4" />
												Add a part
											</Button>
											<Button
												type="button"
												variant="outline"
												disabled={even === null}
												onClick={() => {
													even?.forEach((amount, index) => {
														form.setFieldValue(
															`parts[${index}].amount`,
															amount,
														);
													});
												}}
											>
												Split evenly
											</Button>
										</div>
										<Field data-invalid={refused}>
											{refused ? (
												<FieldError errors={partsField.state.meta.errors} />
											) : (
												<p
													role="status"
													className="mb-0 text-sm text-muted-foreground"
												>
													{remainderText(total, parts)}
												</p>
											)}
										</Field>
									</>
								);
							}}
						</form.Subscribe>
					</div>
				)}
			</form.AppField>
		);
	},
});
