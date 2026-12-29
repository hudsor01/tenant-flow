"use client";

import { CircleCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { RENT_ROLL_STATUS_LABELS } from "#components/rent-roll/rent-roll-row-status";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { formatCount } from "#lib/formatters/count";
import { formatCurrency } from "#lib/utils/currency";

const PROPERTY = "Elm Street Triplex";

const UNITS = [
	{ unit: "Unit 1", tenant: "Priya Shah", owed: 0, daysLate: 0 },
	{ unit: "Unit 2", tenant: "Maria Gonzalez", owed: 0, daysLate: 0 },
	{ unit: "Unit 3", tenant: "Marcus Lee", owed: 900, daysLate: 20 },
] as const;

/**
 * The rent roll from the ad's picture, working: the visitor marks the one late
 * unit paid and the total drops to $0. Made-up data in the app's own words and
 * badges; nothing is saved or sent.
 */
export function SampleRoll() {
	const [paid, setPaid] = useState(false);
	const owed = (amount: number) => (paid ? 0 : amount);
	const total = UNITS.reduce((sum, row) => sum + owed(row.owed), 0);

	return (
		<figure className="m-0 w-full">
			<div className="overflow-hidden rounded-xl bg-card text-foreground shadow-2xl">
				<table className="mb-0 w-full">
					<caption className="sr-only">Sample rent roll for {PROPERTY}</caption>
					<thead>
						<tr>
							<th scope="col" className="px-4 py-3 text-left text-sm sm:px-5">
								{PROPERTY}
							</th>
							<th scope="col" className="px-2 py-3 text-right text-sm">
								Total owed
							</th>
							<th
								scope="col"
								className="w-32 py-3 pr-3 pl-4 text-left text-sm sm:w-40 sm:pl-6"
							>
								Days late
							</th>
						</tr>
					</thead>
					<tbody>
						{UNITS.map((row) => {
							const amount = owed(row.owed);
							return (
								<tr key={row.unit}>
									<th
										scope="row"
										className="bg-transparent px-4 py-3 text-left font-normal sm:px-5"
									>
										<span className="block text-base font-medium">
											{row.unit}
										</span>
										<span className="block text-sm text-muted-foreground">
											{row.tenant}
										</span>
									</th>
									<td className="px-2 py-3 text-right text-base font-medium tabular-nums">
										{formatCurrency(amount)}
									</td>
									<td className="py-3 pr-3 pl-4 sm:pl-6">
										{amount > 0 ? (
											<Badge variant="danger" size="sm">
												<TriangleAlert aria-hidden="true" />
												{`${formatCount(row.daysLate, "day")} late`}
											</Badge>
										) : (
											<Badge variant="success" size="sm">
												<CircleCheck aria-hidden="true" />
												{RENT_ROLL_STATUS_LABELS.paid}
											</Badge>
										)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
				<div className="flex min-h-18 items-center justify-between gap-4 px-4 py-3 sm:px-5">
					<p role="status" className="mb-0 text-base font-medium tabular-nums">
						{paid ? "Everyone has paid" : `${formatCurrency(total)} still owed`}
					</p>
					<Button
						type="button"
						variant="outline"
						onClick={() => setPaid((now) => !now)}
					>
						{paid ? "Start over" : "Mark Unit 3 paid"}
					</Button>
				</div>
			</div>
			<figcaption className="mt-3 text-sm text-primary-foreground">
				Sample data. Try the button.
			</figcaption>
		</figure>
	);
}
