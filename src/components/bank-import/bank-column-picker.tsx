"use client";

import { useId } from "react";
import { Checkbox } from "#components/ui/checkbox";
import { Field, FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import {
	type AmountColumns,
	type BankTable,
	columnValues,
} from "#lib/bank-import/read-bank-file";

/** The columns as chosen so far; -1 is one still to choose. */
export interface ColumnChoice {
	date: number;
	description: number;
	amounts: AmountColumns;
}

export const UNCHOSEN = -1;

export const NO_COLUMNS: ColumnChoice = {
	date: UNCHOSEN,
	description: UNCHOSEN,
	amounts: { kind: "signed", amount: UNCHOSEN, flipped: false },
};

const KINDS: Record<AmountColumns["kind"], string> = {
	signed: "One column for both",
	split: "A column for each",
	typed: "One column, plus one that says debit or credit",
};

function isKind(value: string): value is AmountColumns["kind"] {
	return value in KINDS;
}

function startKind(kind: AmountColumns["kind"]): AmountColumns {
	if (kind === "split") return { kind, moneyOut: UNCHOSEN, moneyIn: UNCHOSEN };
	if (kind === "typed") return { kind, amount: UNCHOSEN, type: UNCHOSEN };
	return { kind, amount: UNCHOSEN, flipped: false };
}

interface BankColumnPickerProps {
	table: BankTable;
	value: ColumnChoice;
	onChange: (value: ColumnChoice) => void;
}

/** Which column holds what, each named with an example from the file. */
export function BankColumnPicker({
	table,
	value,
	onChange,
}: BankColumnPickerProps) {
	const id = useId();
	const { amounts } = value;
	const options = table.columns.map((name, index) => {
		const example = columnValues(table, index)[0];
		if (!example) return name;
		return `${name} (${example.length > 30 ? `${example.slice(0, 29).trim()}…` : example})`;
	});

	const column = (
		key: string,
		label: string,
		chosen: number,
		choose: (index: number) => void,
	) => (
		<Field>
			<FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
			<NativeSelect
				id={`${id}-${key}`}
				wrapperClassName="w-full"
				value={chosen}
				onChange={(event) => choose(Number(event.target.value))}
			>
				<option value={UNCHOSEN}>Choose a column</option>
				{options.map((option, index) => (
					<option key={`${table.columns[index]}-${option}`} value={index}>
						{option}
					</option>
				))}
			</NativeSelect>
		</Field>
	);
	const setAmounts = (next: AmountColumns) =>
		onChange({ ...value, amounts: next });

	return (
		<div className="grid gap-4 sm:grid-cols-2">
			{column("date", "Date", value.date, (date) =>
				onChange({ ...value, date }),
			)}
			{column("description", "Description", value.description, (description) =>
				onChange({ ...value, description }),
			)}
			<Field className="sm:col-span-2">
				<FieldLabel htmlFor={`${id}-kind`}>Money in and money out</FieldLabel>
				<NativeSelect
					id={`${id}-kind`}
					wrapperClassName="w-full"
					value={amounts.kind}
					onChange={({ target }) => {
						if (isKind(target.value)) setAmounts(startKind(target.value));
					}}
				>
					{Object.entries(KINDS).map(([kind, label]) => (
						<option key={kind} value={kind}>
							{label}
						</option>
					))}
				</NativeSelect>
			</Field>
			{amounts.kind === "split" ? (
				<>
					{column("in", "Money in", amounts.moneyIn, (moneyIn) =>
						setAmounts({ ...amounts, moneyIn }),
					)}
					{column("out", "Money out", amounts.moneyOut, (moneyOut) =>
						setAmounts({ ...amounts, moneyOut }),
					)}
				</>
			) : (
				column("amount", "Amount", amounts.amount, (amount) =>
					setAmounts({ ...amounts, amount }),
				)
			)}
			{amounts.kind === "typed"
				? column("type", "Debit or credit", amounts.type, (type) =>
						setAmounts({ ...amounts, type }),
					)
				: null}
			{amounts.kind === "signed" ? (
				<div className="flex items-start gap-2 sm:col-span-2">
					<Checkbox
						id={`${id}-flipped`}
						className="mt-0.5"
						checked={amounts.flipped}
						onCheckedChange={(checked) =>
							setAmounts({ ...amounts, flipped: checked === true })
						}
					/>
					<FieldLabel htmlFor={`${id}-flipped`} className="font-normal">
						Money in and money out are the wrong way round
					</FieldLabel>
				</div>
			) : null}
		</div>
	);
}
