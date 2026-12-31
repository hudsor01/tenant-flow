"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { NativeSelect } from "#components/ui/native-select";
import {
	findPlanByIdentifier,
	getPricingPlan,
	type PricingConfig,
} from "#config/pricing";
import type { ImportedCounts } from "#hooks/api/query-keys/portfolio-import-keys";
import { subscriptionStatusQuery } from "#hooks/api/query-keys/subscription-keys";
import { useImportPortfolioMutation } from "#hooks/api/use-portfolio-import";
import { formatCount } from "#lib/formatters/count";
import { formatLocalYmd } from "#lib/formatters/date";
import {
	type AccountRecords,
	countNew,
	type Portfolio,
} from "#lib/portfolio-import/build-portfolio";
import type { SubscriptionStatusResponse } from "#types/api-contracts";
import { ImportPreview } from "./import-preview";

/** "2 properties, 5 units and 4 tenants", leaving out what is zero. */
export function describeCounts(counts: ImportedCounts): string {
	const parts = [
		counts.properties > 0
			? formatCount(counts.properties, "property", "properties")
			: null,
		counts.units > 0 ? formatCount(counts.units, "unit") : null,
		counts.tenants > 0 ? formatCount(counts.tenants, "tenant") : null,
		counts.leases > 0 ? formatCount(counts.leases, "lease") : null,
	].filter((part) => part !== null);
	return parts.length < 2
		? (parts[0] ?? "")
		: `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

type Tracking = "this" | "next" | "later";
const isTracking = (value: string): value is Tracking =>
	["this", "next", "later"].includes(value);

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long" });
/** Up to this day the month's rent is as likely unpaid as paid. */
const LAST_EARLY_DAY = 5;

/** The plan whose limits apply, or null when the browser can't tell. */
function currentPlan(
	status: SubscriptionStatusResponse | undefined,
): PricingConfig | null {
	if (!status) return null;
	if (status.subscriptionStatus === "free")
		return getPricingPlan("free") ?? null;
	return (
		findPlanByIdentifier(status.stripePriceId).plan ??
		(status.subscriptionStatus === "trialing" && !status.stripePriceId
			? (getPricingPlan("trial") ?? null)
			: null)
	);
}

function limitWarning(
	plan: PricingConfig | null,
	records: AccountRecords,
	added: ImportedCounts,
): string | null {
	if (!plan) return null;
	const properties = records.properties.length + added.properties;
	const units = records.units.length + added.units;
	const over = (total: number, limit: number) => limit > 0 && total > limit;
	if (
		!over(properties, plan.limits.properties) &&
		!over(units, plan.limits.units)
	) {
		return null;
	}
	return `${plan.name} covers ${formatCount(plan.limits.properties, "property", "properties")} and ${formatCount(plan.limits.units, "unit")}. With this file you would have ${properties} and ${units}.`;
}

/** The preview, when rent tracking starts, and the one button that saves. */
export function ImportSave({
	portfolio,
	records,
	today,
	onSaved,
}: {
	portfolio: Portfolio;
	records: AccountRecords;
	today: string;
	onSaved: (counts: ImportedCounts) => void;
}) {
	const id = useId();
	const save = useImportPortfolioMutation();
	const subscription = useQuery(subscriptionStatusQuery.subscriptionStatus());
	const [year = 0, month = 1, dayOfMonth = 1] = today.split("-").map(Number);
	const thisMonth = new Date(year, month - 1, 1);
	const nextMonth = new Date(year, month, 1);
	const [tracking, setTracking] = useState<Tracking>(
		dayOfMonth <= LAST_EARLY_DAY ? "this" : "next",
	);

	const added: ImportedCounts = {
		properties: countNew(portfolio.properties),
		units: countNew(portfolio.units),
		tenants: countNew(portfolio.tenants),
		leases: portfolio.leases.length,
	};
	const summary = describeCounts(added);
	const warning = limitWarning(currentPlan(subscription.data), records, added);
	const start = { this: thisMonth, next: nextMonth, later: null }[tracking];

	return (
		<Card>
			<CardHeader>
				<CardTitle>Check what will be added</CardTitle>
				<CardDescription>
					{summary
						? `This file adds ${summary}. Nothing is saved yet.`
						: portfolio.units.length > 0
							? "Everything in this file is already in your account."
							: "Nothing in this file can be added yet."}
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col items-stretch gap-6">
				{warning ? (
					<Alert>
						<AlertTitle>This file is larger than your plan</AlertTitle>
						<AlertDescription>
							<p className="mb-0">
								{`${warning} Take some rows out of the file, or `}
								<Link
									href="/billing/plans"
									className="text-primary-text underline decoration-current"
								>
									choose a larger plan
								</Link>
								.
							</p>
						</AlertDescription>
					</Alert>
				) : null}
				<ImportPreview portfolio={portfolio} />
				{summary && added.leases > 0 ? (
					<Field className="max-w-md">
						<FieldLabel htmlFor={`${id}-tracking`}>
							Start tracking rent
						</FieldLabel>
						<NativeSelect
							id={`${id}-tracking`}
							wrapperClassName="w-full"
							value={tracking}
							onChange={({ target }) => {
								if (isTracking(target.value)) setTracking(target.value);
							}}
							aria-describedby={`${id}-tracking-note`}
						>
							<option value="this">
								{`With ${MONTH.format(thisMonth)}'s rent`}
							</option>
							<option value="next">
								{`With ${MONTH.format(nextMonth)}'s rent`}
							</option>
							<option value="later">Not yet</option>
						</NativeSelect>
						<FieldDescription id={`${id}-tracking-note`} className="mb-0">
							{tracking === "this"
								? "This month's rent shows as unpaid until you record it, and as late once its due date has passed."
								: tracking === "next"
									? "The rent roll fills in from the 1st. Nothing shows as late before then."
									: "Start it for each lease later, from the Rent Roll page."}
						</FieldDescription>
					</Field>
				) : null}
				{summary ? (
					<Button
						type="button"
						className="min-h-11 self-start"
						disabled={save.isPending}
						onClick={() =>
							save.mutate(
								{
									portfolio,
									trackingStart: start ? formatLocalYmd(start) : null,
								},
								{ onSuccess: onSaved },
							)
						}
					>
						{save.isPending ? "Adding…" : "Add to my account"}
					</Button>
				) : null}
			</CardContent>
		</Card>
	);
}
