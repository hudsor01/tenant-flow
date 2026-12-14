"use client";

import { useQuery } from "@tanstack/react-query";
import { DollarSign, Percent, Receipt, TrendingUp } from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import { Stat, StatIndicator, StatLabel, StatValue } from "#components/ui/stat";
import { propertyQueries } from "#hooks/api/query-keys/property-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency, formatPercentage } from "#lib/utils/currency";

interface PropertyPerformanceSectionProps {
	propertyId: string;
}

export function PropertyPerformanceSection({
	propertyId,
}: PropertyPerformanceSectionProps) {
	const today = useLocalToday();
	const { data, isLoading, isError } = useQuery(
		propertyQueries.performance(propertyId, today),
	);

	if (isLoading) {
		return (
			<Card>
				<CardHeader>
					<CardTitle>Performance (last 12 months)</CardTitle>
					<CardDescription>
						Trailing 12-month rent received and expenses; current occupancy
					</CardDescription>
				</CardHeader>
				<CardContent>
					<div className="@container/property-performance">
						<div className="grid grid-cols-1 @min-[31rem]/property-performance:grid-cols-2 @min-[62.5rem]/property-performance:grid-cols-4 gap-4">
							{Array.from({ length: 4 }).map((_, i) => (
								<Skeleton key={i} className="h-24 w-full" />
							))}
						</div>
					</div>
				</CardContent>
			</Card>
		);
	}

	if (isError || !data) {
		return (
			<Card>
				<CardHeader>
					<CardTitle>Performance (last 12 months)</CardTitle>
					<CardDescription>
						Trailing 12-month rent received and expenses; current occupancy
					</CardDescription>
				</CardHeader>
				<CardContent>
					<p className="mb-0 text-sm text-muted-foreground">
						No performance data yet. Metrics will appear once you have recorded
						rent, expenses, or leases for this property.
					</p>
				</CardContent>
			</Card>
		);
	}

	// The server's body before 20261110123116 reports no rent received, and its
	// expenses cover another window: the money tiles say so instead of $0.
	const property =
		data.status === "ready" ? (data.properties[0] ?? null) : null;
	const occupancyRate =
		data.status === "ready"
			? (data.properties[0]?.occupancyRate ?? 0)
			: (data.occupancy[0]?.occupancyRate ?? 0);
	// QA 2026-11-29 F10: every figure is neutral, as on every other stat row.
	// The tiles coloured rent green and expenses red whatever the amount, so
	// $0.00 of expenses read as a loss; a net loss keeps its minus sign.
	const metrics = [
		{
			label: "Rent Received",
			value: property ? formatCurrency(property.rentReceived) : null,
			icon: DollarSign,
		},
		{
			label: "Expenses",
			value: property ? formatCurrency(property.expenses) : null,
			icon: Receipt,
		},
		{
			label: "Net Income",
			value: property ? formatCurrency(property.netIncome) : null,
			icon: TrendingUp,
		},
		{
			label: "Occupancy",
			value: formatPercentage(occupancyRate),
			icon: Percent,
		},
	];
	const statedWindow = data.status === "ready" ? data.window : null;

	return (
		<Card>
			<CardHeader>
				<CardTitle>Performance (last 12 months)</CardTitle>
				<CardDescription>
					{statedWindow
						? `Rent received and expenses, ${formatDate(statedWindow.start_date)} to ${formatDate(statedWindow.end_date)}. Occupancy is current.`
						: "Rent received isn't available yet. Occupancy is current."}
				</CardDescription>
			</CardHeader>
			<CardContent>
				{/* The tiles are the Stat primitive (QA 2026-11-29 F10), as every
				    other stat row's are: its label case and 32px figure, where
				    these drew an uppercase label and a 24px figure. The columns
				    step on the card's own width, never the viewport's (66.2-39
				    fix round 4, Part 8c): one until two tiles hold
				    $1,234,567.00, four from where four do. */}
				<div className="@container/property-performance">
					<div className="grid grid-cols-1 @min-[31rem]/property-performance:grid-cols-2 @min-[62.5rem]/property-performance:grid-cols-4 gap-4">
						{metrics.map((metric) => (
							<Stat key={metric.label} className="h-full">
								<StatLabel>{metric.label}</StatLabel>
								<StatIndicator variant="icon" color="primary">
									<metric.icon aria-hidden="true" />
								</StatIndicator>
								{metric.value === null ? (
									<StatValue className="text-base text-muted-foreground">
										Unavailable
									</StatValue>
								) : (
									<StatValue>{metric.value}</StatValue>
								)}
							</Stat>
						))}
					</div>
				</div>
			</CardContent>
		</Card>
	);
}
