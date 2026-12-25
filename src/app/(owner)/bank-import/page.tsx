import { BankImport } from "#components/bank-import/bank-import";

export default function BankImportPage() {
	return (
		<div className="min-h-full space-y-6 bg-background p-6 lg:p-8">
			<div>
				<h1 className="typography-h1">Bank Import</h1>
				<p className="mb-0 text-muted-foreground">
					Read the transactions in a file from your bank.
				</p>
			</div>
			<BankImport />
		</div>
	);
}
