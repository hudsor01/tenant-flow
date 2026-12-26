"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CardLoadState } from "#components/shared/card-load-state";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	type BankImportFile,
	bankImportQueries,
	IMPORTS_SHOWN,
} from "#hooks/api/query-keys/bank-import-keys";
import { useRemoveBankImportMutation } from "#hooks/api/use-bank-imports";
import { formatCount } from "#lib/formatters/count";

const DAY = { month: "short", day: "numeric", year: "numeric" } as const;

/** The files already imported, each removable with the rows it added. */
export function BankImportFiles() {
	const files = useQuery(bankImportQueries.files());
	const remove = useRemoveBankImportMutation();
	const [removing, setRemoving] = useState<BankImportFile | null>(null);
	const [open, setOpen] = useState(false);

	if (files.data?.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle>Imported files</CardTitle>
				<CardDescription>
					{files.data?.length === IMPORTS_SHOWN
						? `Your latest ${IMPORTS_SHOWN}.`
						: "Remove a file to take back the transactions it added."}
				</CardDescription>
			</CardHeader>
			<CardContent>
				{files.data ? (
					<ul className="m-0 list-none divide-y pl-0 [&>li]:mb-0">
						{files.data.map((file) => (
							<li
								key={file.id}
								className="flex flex-col items-start gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
							>
								<div className="min-w-0">
									<p className="mb-0 font-medium wrap-anywhere">
										{file.fileName}
									</p>
									<p className="mb-0 text-sm text-muted-foreground wrap-anywhere">
										{[
											file.accountName,
											new Date(file.importedAt).toLocaleDateString(
												undefined,
												DAY,
											),
											`${file.added} saved`,
											...(file.repeated > 0
												? [`${file.repeated} already saved`]
												: []),
										].join(" · ")}
									</p>
								</div>
								<Button
									type="button"
									variant="outline"
									aria-label={`Remove ${file.fileName}`}
									onClick={() => {
										setRemoving(file);
										setOpen(true);
									}}
								>
									Remove
								</Button>
							</li>
						))}
					</ul>
				) : (
					<CardLoadState
						failed={files.isError}
						failedMessage="Couldn't load your imported files."
						onRetry={() => void files.refetch()}
						rowClassName="h-12"
						className="space-y-3"
					/>
				)}
			</CardContent>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title="Remove this file?"
				description={
					removing
						? `This deletes the ${formatCount(removing.added, "transaction")} it added to ${removing.accountName}. You can import the file again.`
						: ""
				}
				confirmText="Remove"
				loading={remove.isPending}
				onConfirm={() => {
					if (removing) remove.mutate({ id: removing.id });
				}}
			/>
		</Card>
	);
}
