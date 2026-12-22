"use client";

import { Info } from "lucide-react";
import Link from "next/link";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card, CardContent, CardHeader } from "#components/ui/card";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import { rentRollMonthLabel } from "./rent-roll-month";
import { RentRollTable } from "./rent-roll-table";
import { RentRollTotalsStrip } from "./rent-roll-totals-strip";
import { sampleRentRoll } from "./sample-rent-roll";

/**
 * The Rent Roll page's strip and table over a made-up portfolio, so a new
 * owner sees where setup leads before typing anything. It reads and writes
 * nothing, and says it is a sample above the figures.
 */
export function SampleRentRoll() {
	const roll = sampleRentRoll(useLocalToday());
	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<div className="mb-6">
				<h1 className="typography-h1">Sample Rent Roll</h1>
				<p className="mb-0 mt-1 text-sm text-muted-foreground">
					Who has paid, who is late and what each tenant owes, on one page.
				</p>
			</div>
			<div className="space-y-6">
				<Alert>
					<Info aria-hidden="true" />
					<AlertTitle>These properties and tenants are made up</AlertTitle>
					<AlertDescription>
						<p className="mb-0">
							Your own rent roll fills in once you add a property, a unit and
							its tenant.
						</p>
						<Button asChild className="mt-2 min-h-11">
							<Link href="/dashboard">Set up yours</Link>
						</Button>
					</AlertDescription>
				</Alert>
				<RentRollTotalsStrip roll={roll} />
				<Card className="@container/rent-roll">
					<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
						<h2
							data-slot="card-title"
							className="text-base font-medium leading-none"
						>
							{rentRollMonthLabel(roll.month.slice(0, 7))}
						</h2>
						<p className="mb-0 text-sm text-muted-foreground">
							{`${formatCount(roll.totals.units, "unit")} across ${formatCount(roll.totals.properties, "property", "properties")}`}
						</p>
					</CardHeader>
					<CardContent className="px-0">
						<RentRollTable roll={roll} readOnly />
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
