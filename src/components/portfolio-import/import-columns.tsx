"use client";

import { useId } from "react";
import { Field, FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import {
	type ColumnMap,
	IMPORT_FIELDS,
	type ImportField,
} from "#lib/portfolio-import/columns";
import type { SheetTable } from "#lib/portfolio-import/read-sheet";

const LABELS: Record<ImportField, string> = {
	property: "Property name",
	address: "Address",
	city: "City",
	state: "State",
	zip: "ZIP code",
	type: "Property type",
	unit: "Unit number",
	bedrooms: "Bedrooms",
	bathrooms: "Bathrooms",
	squareFeet: "Square feet",
	rent: "Monthly rent",
	tenant: "Tenant's full name",
	firstName: "Tenant's first name",
	lastName: "Tenant's last name",
	email: "Tenant's email",
	phone: "Tenant's phone",
	leaseStart: "Lease start",
	leaseEnd: "Lease end",
	deposit: "Security deposit",
	dueDay: "Day rent is due",
};

const NOT_IN_FILE = -1;

function withExample(table: SheetTable, index: number): string {
	const name = table.columns[index] ?? "";
	const example = table.lines
		.map(({ cells }) => cells[index]?.trim())
		.find(Boolean);
	if (!example) return name;
	return `${name} (${example.length > 30 ? `${example.slice(0, 29).trim()}…` : example})`;
}

/** Which column holds what, each named with an example from the file. */
export function ImportColumns({
	table,
	value,
	onChange,
}: {
	table: SheetTable;
	value: ColumnMap;
	onChange: (value: ColumnMap) => void;
}) {
	const id = useId();
	const options = table.columns.map((name, index) => ({
		key: `${index}-${name}`,
		index,
		label: withExample(table, index),
	}));

	const choose = (field: ImportField, index: number) => {
		const next = { ...value };
		if (index === NOT_IN_FILE) delete next[field];
		else next[field] = index;
		onChange(next);
	};

	return (
		<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{IMPORT_FIELDS.map((field) => (
				<Field key={field}>
					<FieldLabel htmlFor={`${id}-${field}`}>{LABELS[field]}</FieldLabel>
					<NativeSelect
						id={`${id}-${field}`}
						wrapperClassName="w-full"
						value={value[field] ?? NOT_IN_FILE}
						onChange={({ target }) => choose(field, Number(target.value))}
					>
						<option value={NOT_IN_FILE}>Not in the file</option>
						{options.map(({ key, index, label }) => (
							<option key={key} value={index}>
								{label}
							</option>
						))}
					</NativeSelect>
				</Field>
			))}
		</div>
	);
}
