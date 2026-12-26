"use client";

import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { NativeSelect } from "#components/ui/native-select";
import {
	accountNameSchema,
	type BankAccount,
	bankImportQueries,
} from "#hooks/api/query-keys/bank-import-keys";
import { useSaveBankRowsMutation } from "#hooks/api/use-bank-imports";
import type { BankColumns } from "#lib/bank-import/read-bank-file";
import type { BankTransactions } from "#lib/bank-import/read-transactions";
import { formatCount } from "#lib/formatters/count";
import { BankRowsPreview } from "./bank-rows-preview";

const NEW_ACCOUNT = "new";
const NONE_REPEATED: ReadonlySet<number> = new Set();

interface BankSaveFormProps {
	accounts: readonly BankAccount[];
	file: { id: string; name: string; columnNames: string[] };
	columns: BankColumns;
	rows: BankTransactions;
	onSaved: () => void;
}

/** Which account the file is from, its rows, and saving the new ones. */
export function BankSaveForm({
	accounts,
	file,
	columns,
	rows,
	onSaved,
}: BankSaveFormProps) {
	const id = useId();
	const [choice, setChoice] = useState(accounts.length > 0 ? "" : NEW_ACCOUNT);
	const [newName, setNewName] = useState("");
	const [problem, setProblem] = useState<string | null>(null);
	const save = useSaveBankRowsMutation();

	// A new account named like an old one is the old one.
	const typed = newName.trim().toLowerCase();
	const account = accounts.find((known) =>
		choice === NEW_ACCOUNT
			? known.name.toLowerCase() === typed
			: known.id === choice,
	);
	const check = useQuery(
		bankImportQueries.repeated(
			account?.id ?? null,
			file.id,
			columns,
			rows.transactions,
		),
	);
	// The previous account's answer shows while the next one loads.
	const repeated =
		account && check.data && !check.isPlaceholderData
			? new Set(check.data)
			: NONE_REPEATED;
	const fresh = rows.transactions.length - repeated.size;

	const submit = async () => {
		if (choice === "") {
			setProblem("Choose the account this file is from.");
			return;
		}
		const name = accountNameSchema.safeParse(account?.name ?? newName);
		if (!name.success) {
			setProblem(name.error.issues[0]?.message ?? "Name the account.");
			return;
		}
		setProblem(null);
		try {
			await save.mutateAsync({
				accountName: name.data,
				fileName: file.name,
				columns: { names: file.columnNames, chosen: columns },
				rows: rows.transactions,
			});
			onSaved();
		} catch {
			// The mutation said so in its toast; the file stays open.
		}
	};

	const problemId = `${id}-problem`;
	// The name's problem shows on the name, the account's on the account.
	const naming = choice === NEW_ACCOUNT;
	const error = problem ? (
		<FieldError id={problemId}>{problem}</FieldError>
	) : null;

	return (
		<form
			noValidate
			className="flex flex-col gap-6"
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<div className="grid gap-4 sm:grid-cols-2">
				{accounts.length > 0 ? (
					<Field>
						<FieldLabel htmlFor={`${id}-account`}>Account</FieldLabel>
						<NativeSelect
							id={`${id}-account`}
							wrapperClassName="w-full"
							value={choice}
							onChange={(event) => {
								setChoice(event.target.value);
								setProblem(null);
							}}
							aria-invalid={!naming && problem !== null}
							aria-describedby={!naming && problem ? problemId : undefined}
						>
							<option value="">Choose an account</option>
							{accounts.map((known) => (
								<option key={known.id} value={known.id}>
									{known.name}
								</option>
							))}
							<option value={NEW_ACCOUNT}>A new account</option>
						</NativeSelect>
						{naming ? null : error}
					</Field>
				) : null}
				{naming ? (
					<Field>
						<FieldLabel htmlFor={`${id}-name`}>Account name</FieldLabel>
						<Input
							id={`${id}-name`}
							value={newName}
							maxLength={60}
							autoComplete="off"
							placeholder="Checking"
							onChange={(event) => {
								setNewName(event.target.value);
								setProblem(null);
							}}
							aria-invalid={problem !== null}
							aria-describedby={problem ? problemId : undefined}
						/>
						{error}
					</Field>
				) : null}
			</div>
			<BankRowsPreview rows={rows} repeated={repeated} />
			<div className="flex flex-wrap items-center gap-4">
				<Button type="submit" disabled={save.isPending || fresh === 0}>
					{save.isPending
						? "Saving..."
						: fresh === 0
							? "Nothing new to save"
							: `Save ${formatCount(fresh, "transaction")}`}
				</Button>
				{repeated.size > 0 ? (
					<p className="mb-0 text-sm text-muted-foreground">
						{`${formatCount(repeated.size, "transaction")} already saved from an earlier file.`}
					</p>
				) : null}
				{account && check.isError ? (
					<p className="mb-0 text-sm text-muted-foreground">
						Couldn't check for repeats. Any will still be skipped when you save.
					</p>
				) : null}
			</div>
		</form>
	);
}
