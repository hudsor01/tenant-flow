/**
 * Bank statement imports (phase 66.7, BANK-03): the owner's accounts, the
 * files they imported, and saving one. `import_bank_transactions` skips rows
 * the account already has; the check here only says which before saving.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { BankColumns } from "#lib/bank-import/read-bank-file";
import type { BankTransactions } from "#lib/bank-import/read-transactions";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { asRow, requireNumber } from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import { parseInput } from "#lib/validation/parse-input";
import { mutationKeys } from "../mutation-keys";

type BankRow = BankTransactions["transactions"][number];

/** What the owner chose for a file, kept for the next with the same columns. */
interface SavedColumns {
	/** The file's column names, in order. */
	names: string[];
	chosen: BankColumns;
}

export interface BankAccount {
	id: string;
	name: string;
	/** Null when what is saved no longer reads as a choice of columns. */
	columns: SavedColumns | null;
}

export interface BankImportFile {
	id: string;
	accountName: string;
	fileName: string;
	added: number;
	repeated: number;
	importedAt: string;
}

interface SaveBankRowsInput {
	accountName: string;
	fileName: string;
	columns: SavedColumns;
	rows: readonly BankRow[];
}

/** Files listed on the page, newest first. */
export const IMPORTS_SHOWN = 100;

const index = z.number().int().nonnegative();
const savedColumnsSchema: z.ZodType<SavedColumns> = z.object({
	names: z.array(z.string()),
	chosen: z.object({
		date: index,
		description: index,
		amounts: z.discriminatedUnion("kind", [
			z.object({
				kind: z.literal("signed"),
				amount: index,
				flipped: z.boolean(),
			}),
			z.object({ kind: z.literal("split"), moneyOut: index, moneyIn: index }),
			z.object({ kind: z.literal("typed"), amount: index, type: index }),
		]),
	}),
});

export const accountNameSchema = z
	.string()
	.trim()
	.min(1, "Name the account, such as Checking.")
	.max(60, "Use a shorter name.")
	.regex(/^(?!.*\d{8})/, "Use a name, not the account number.");

const saveSchema = z.object({ accountName: accountNameSchema });

const toRpcRows = (rows: readonly BankRow[]) =>
	rows.map(({ line, date, amount, description }) => ({
		line,
		date,
		amount,
		description,
	}));

export const bankImportKeys = {
	all: ["bank-imports"] as const,
};

export const bankImportQueries = {
	/** The accounts with a file imported, the last used first. */
	accounts: () =>
		queryOptions({
			queryKey: [...bankImportKeys.all, "accounts"] as const,
			queryFn: async (): Promise<BankAccount[]> => {
				const { data, error } = await createClient()
					.from("bank_accounts")
					.select("id, name, columns, bank_imports!inner(id)")
					.order("last_import_at", { ascending: false })
					.limit(1, { referencedTable: "bank_imports" })
					.limit(100);
				if (error) handlePostgrestError(error, "bank accounts");
				return (data ?? []).map(({ id, name, columns }) => ({
					id,
					name,
					columns: savedColumnsSchema.safeParse(columns).data ?? null,
				}));
			},
		}),

	/** The files imported, newest first. */
	files: () =>
		queryOptions({
			queryKey: [...bankImportKeys.all, "files"] as const,
			queryFn: async (): Promise<BankImportFile[]> => {
				const { data, error } = await createClient()
					.from("bank_imports")
					.select(
						"id, file_name, added, repeated, created_at, bank_accounts!inner(name)",
					)
					.order("created_at", { ascending: false })
					.limit(IMPORTS_SHOWN);
				if (error) handlePostgrestError(error, "bank imports");
				return (data ?? []).map((row) => ({
					id: row.id,
					accountName: row.bank_accounts.name,
					fileName: row.file_name,
					added: row.added,
					repeated: row.repeated,
					importedAt: row.created_at,
				}));
			},
		}),

	/**
	 * The file's lines the account already has. `fileId` stands for the open
	 * file, so its rows stay out of the key.
	 */
	repeated: (
		accountId: string | null,
		fileId: string,
		chosen: BankColumns | null,
		rows: readonly BankRow[],
	) =>
		queryOptions({
			queryKey: [
				...bankImportKeys.all,
				"repeated",
				accountId,
				fileId,
				chosen,
			] as const,
			queryFn: async (): Promise<number[]> => {
				const { data, error } = await createClient().rpc(
					"get_repeated_bank_lines",
					{
						p_account_id: parseInput(uuidSchema, accountId),
						p_rows: toRpcRows(rows),
					},
				);
				if (error) handlePostgrestError(error, "bank transactions");
				return data ?? [];
			},
			enabled: accountId !== null && rows.length > 0,
			staleTime: 0,
			gcTime: 0,
		}),
};

export const bankImportMutations = {
	save: () =>
		mutationOptions<
			{ added: number; repeated: number },
			Error,
			SaveBankRowsInput
		>({
			mutationKey: mutationKeys.bankImports.save,
			mutationFn: async (input) => {
				const { accountName } = parseInput(saveSchema, input);
				const { names, chosen } = input.columns;
				const { data, error } = await createClient().rpc(
					"import_bank_transactions",
					{
						p_account_name: accountName,
						p_file_name: input.fileName,
						p_columns: { names, chosen: { ...chosen } },
						p_rows: toRpcRows(input.rows),
					},
				);
				if (error) handlePostgrestError(error, "bank transactions");
				const saved = asRow("import_bank_transactions", data);
				return {
					added: requireNumber("import_bank_transactions", saved, "added"),
					repeated: requireNumber(
						"import_bank_transactions",
						saved,
						"repeated",
					),
				};
			},
		}),

	/** Removes a file and the rows it added. */
	remove: () =>
		mutationOptions<void, Error, { id: string }>({
			mutationKey: mutationKeys.bankImports.remove,
			mutationFn: async ({ id }) => {
				const { error } = await createClient()
					.from("bank_imports")
					.delete()
					.eq("id", parseInput(uuidSchema, id));
				// Refused while a deposit of the file is matched to rent.
				if (error?.code === "22023")
					throw new ExpectedRefusalError(error.message);
				if (error) handlePostgrestError(error, "bank imports");
			},
		}),
};
