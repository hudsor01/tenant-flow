import { PortfolioImport } from "#components/portfolio-import/portfolio-import";

export default function ImportPage() {
	return (
		<div className="min-h-full space-y-6 bg-background p-6 lg:p-8">
			<div>
				<h1 className="typography-h1">Import a Spreadsheet</h1>
				<p className="mb-0 text-muted-foreground">
					Bring in your properties, units, tenants and leases from one file.
				</p>
			</div>
			<PortfolioImport />
		</div>
	);
}
