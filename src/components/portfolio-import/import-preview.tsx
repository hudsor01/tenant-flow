"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { ScrollRegion } from "#components/ui/scroll-region";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import type {
	LineNote,
	PlannedLease,
	Portfolio,
} from "#lib/portfolio-import/build-portfolio";
import { formatCurrency } from "#lib/utils/currency";

const LINES_SHOWN = 10;
const PROPERTIES_SHOWN = 10;

const leaseDates = ({ start_date, end_date }: PlannedLease) =>
	end_date
		? `${formatDate(start_date)} to ${formatDate(end_date)}`
		: `From ${formatDate(start_date)}, month to month`;

function LineList({ lines }: { lines: readonly LineNote[] }) {
	const [all, setAll] = useState(false);
	const shown = all ? lines : lines.slice(0, LINES_SHOWN);
	return (
		<>
			<ul className="m-0 flex list-none flex-col gap-1 pl-0 text-sm [&>li]:mb-0">
				{shown.map(({ line, text }, index) => (
					<li key={`${line}-${index}`} className="wrap-anywhere">
						{`Row ${line}: ${text}`}
					</li>
				))}
			</ul>
			{lines.length > shown.length ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={() => setAll(true)}
				>
					{`Show all ${lines.length}`}
				</Button>
			) : null}
		</>
	);
}

/** Everything the file adds, by property, and every row it can't. */
export function ImportPreview({ portfolio }: { portfolio: Portfolio }) {
	const [all, setAll] = useState(false);
	const { properties, units, tenants, leases, leftOut, notes } = portfolio;
	const shown = all ? properties : properties.slice(0, PROPERTIES_SHOWN);

	return (
		<div className="flex flex-col items-stretch gap-6">
			{leftOut.length > 0 ? (
				<Alert>
					<AlertTriangle aria-hidden="true" />
					<AlertTitle>
						{`${formatCount(leftOut.length, "row")} will be left out`}
					</AlertTitle>
					<AlertDescription className="flex flex-col items-start gap-2">
						<LineList lines={leftOut} />
					</AlertDescription>
				</Alert>
			) : null}
			{notes.length > 0 ? (
				<section
					aria-label="Worth checking"
					className="flex flex-col items-start gap-2"
				>
					<h3 className="mb-0 text-sm font-medium">Worth checking</h3>
					<LineList lines={notes} />
				</section>
			) : null}
			{shown.map((property, propertyIndex) => {
				const rows = units.flatMap((unit, unitIndex) =>
					unit.property === propertyIndex
						? [
								{
									unit,
									lease: leases.find((lease) => lease.unit === unitIndex),
								},
							]
						: [],
				);
				return (
					<section
						key={`${property.address_line1}-${property.postal_code}-${property.id}`}
						aria-label={property.name}
						className="flex flex-col gap-2"
					>
						<div>
							<h3 className="mb-0 text-base font-medium wrap-anywhere">
								{property.name}
							</h3>
							<p className="mb-0 text-sm text-muted-foreground wrap-anywhere">
								{property.id
									? "Already in your account"
									: `${property.address_line1}, ${property.city}, ${property.state} ${property.postal_code}`}
							</p>
						</div>
						{rows.length > 0 ? (
							<ScrollRegion className="overflow-x-auto rounded-md border">
								<Table>
									<TableHeader>
										<TableRow>
											<TableHead>Unit</TableHead>
											<TableHead>Rent</TableHead>
											<TableHead>Tenant and lease</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{rows.map(({ unit, lease }) => {
											const tenant = lease ? tenants[lease.tenant] : undefined;
											return (
												<TableRow key={unit.unit_number}>
													<TableCell>
														{unit.unit_number}
														{unit.id ? (
															<span className="block text-xs text-muted-foreground">
																Already in your account
															</span>
														) : null}
													</TableCell>
													<TableCell className="tabular-nums">
														{formatCurrency(
															lease?.rent_amount ?? unit.rent_amount,
														)}
													</TableCell>
													<TableCell className="whitespace-normal">
														{tenant
															? [tenant.first_name, tenant.last_name]
																	.filter(Boolean)
																	.join(" ")
															: null}
														<span className="block text-muted-foreground">
															{lease ? leaseDates(lease) : "No new lease"}
														</span>
													</TableCell>
												</TableRow>
											);
										})}
									</TableBody>
								</Table>
							</ScrollRegion>
						) : null}
					</section>
				);
			})}
			{properties.length > shown.length ? (
				<Button
					type="button"
					variant="outline"
					className="self-start"
					onClick={() => setAll(true)}
				>
					{`Show all ${formatCount(properties.length, "property", "properties")}`}
				</Button>
			) : null}
		</div>
	);
}
