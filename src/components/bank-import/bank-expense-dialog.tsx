"use client";

import { useSelector } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import {
	ExpenseCategorySelect,
	ExpensePayeeInput,
	ExpensePropertySelect,
	ExpenseUnitSelect,
	expenseUnitChoices,
} from "#components/expenses/expense-form-fields";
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
import { Field, FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import {
	type MatchWithdrawalInput,
	type WithdrawalExpenseValues,
	withdrawalExpenseSchema,
} from "#hooks/api/query-keys/bank-withdrawal-keys";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { unitQueries } from "#hooks/api/query-keys/unit-keys";
import { useMatchWithdrawalMutation } from "#hooks/api/use-bank-withdrawals";
import { type BankReviewRow, daysApart } from "#lib/bank-import/review-row";
import {
	type PayeeHistory,
	payeeFrom,
	type RecordedExpense,
} from "#lib/bank-import/suggest-withdrawal";
import { formatDate } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { formatCurrency } from "#lib/utils/currency";
import { expenseLabel } from "./match-labels";

interface BankExpenseDialogProps {
	withdrawal: BankReviewRow;
	/** Those recorded around this time and matched to nothing. */
	expenses: readonly RecordedExpense[];
	/** How this payee's last expense was recorded, to start from. */
	last: PayeeHistory | null;
	/** The match was refused: the expenses may be out of date. */
	onRefused: () => void;
	onClose: () => void;
}

/**
 * What one withdrawal was, chosen by hand: an expense already recorded, or a
 * new one for the withdrawal's own amount and day.
 */
export function BankExpenseDialog({
	withdrawal,
	expenses,
	last,
	onRefused,
	onClose,
}: BankExpenseDialogProps) {
	const id = useId();
	const match = useMatchWithdrawalMutation();
	const [recordedId, setRecordedId] = useState("");

	/** The likeliest first: the same amount, then the nearest day. */
	const listed = [...expenses].sort(
		(a, b) =>
			Number(b.amount === withdrawal.amount) -
				Number(a.amount === withdrawal.amount) ||
			daysApart(a.expenseDate, withdrawal.postedOn) -
				daysApart(b.expenseDate, withdrawal.postedOn),
	);

	const save = async (expense: MatchWithdrawalInput["expense"]) => {
		try {
			await match.mutateAsync({ withdrawalId: withdrawal.id, expense });
			onClose();
		} catch {
			// The mutation said so in its toast; what is filled in stays.
			onRefused();
		}
	};

	const defaultValues: WithdrawalExpenseValues = {
		property_id: last?.propertyId ?? "",
		unit_id: last?.unitId ?? null,
		category: last?.category ?? "",
		vendor_name: last?.payee ?? payeeFrom(withdrawal.description),
	};
	const form = useAppForm({
		defaultValues,
		validators: { onChange: withdrawalExpenseSchema },
		onSubmit: ({ value }) => save(value),
	});
	const propertyId = useSelector(form.store, (s) => s.values.property_id);
	const properties = useQuery(propertyQueries.selectOptions());
	const { unitsPending, unitOptions } = expenseUnitChoices(
		useQuery({
			...unitQueries.byProperty(propertyId),
			enabled: propertyId !== "",
		}),
		null,
	);

	// One property: it is the only answer, so it starts chosen.
	useEffect(() => {
		const only = properties.data?.length === 1 ? properties.data[0] : undefined;
		if (only && form.getFieldValue("property_id") === "")
			form.setFieldValue("property_id", only.id, { dontUpdateMeta: true });
	}, [properties.data, form]);

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<DialogContent>
				<form
					noValidate
					onSubmit={(event) => {
						event.preventDefault();
						void (recordedId ? save(recordedId) : form.handleSubmit());
					}}
				>
					<DialogHeader>
						<DialogTitle>What was this withdrawal?</DialogTitle>
						<DialogDescription className="mb-0 wrap-anywhere">
							{`${formatCurrency(withdrawal.amount)} on ${formatDate(withdrawal.postedOn)}. ${withdrawal.description}`}
						</DialogDescription>
					</DialogHeader>
					<DialogBody>
						<div className="my-4 flex flex-col gap-4">
							{listed.length > 0 ? (
								<Field>
									<FieldLabel htmlFor={`${id}-recorded`}>
										Did you already record it?
									</FieldLabel>
									<NativeSelect
										id={`${id}-recorded`}
										wrapperClassName="w-full"
										value={recordedId}
										onChange={(event) => setRecordedId(event.target.value)}
									>
										<option value="">No, add a new expense</option>
										{listed.map((expense) => (
											<option key={expense.id} value={expense.id}>
												{`${formatCurrency(expense.amount)}, ${formatDate(expense.expenseDate)}, ${expenseLabel(expense)}`}
											</option>
										))}
									</NativeSelect>
								</Field>
							) : null}
							{recordedId ? null : (
								<>
									<form.AppField
										name="property_id"
										listeners={{
											// Another property's units are not this one's.
											onChange: () => form.setFieldValue("unit_id", null),
										}}
									>
										{() => (
											<ExpensePropertySelect
												properties={properties.data ?? []}
												isLoading={properties.isLoading}
												loadFailed={properties.isError}
											/>
										)}
									</form.AppField>
									<form.AppField name="unit_id">
										{() => (
											<ExpenseUnitSelect
												units={unitOptions}
												disabled={propertyId === ""}
												isLoading={unitsPending}
											/>
										)}
									</form.AppField>
									<form.AppField name="category">
										{() => <ExpenseCategorySelect />}
									</form.AppField>
									<form.AppField name="vendor_name">
										{() => <ExpensePayeeInput />}
									</form.AppField>
								</>
							)}
						</div>
					</DialogBody>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							disabled={match.isPending}
							onClick={onClose}
						>
							Cancel
						</Button>
						<Button type="submit" disabled={match.isPending}>
							{recordedId ? "Save match" : "Save expense"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
