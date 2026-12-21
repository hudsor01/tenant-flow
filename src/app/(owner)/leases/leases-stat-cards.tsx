import { AlertTriangle, Check, Clock, FileText } from "lucide-react";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import {
	EXPIRING_LEASE_LABEL,
	LEASE_STATUS_LABELS,
} from "#lib/constants/status-types";

interface LeasesStatCardsProps {
	totalLeases: number;
	activeLeases: number;
	expiringLeases: number;
	pendingLeases: number;
}

export function LeasesStatCards({
	totalLeases,
	activeLeases,
	expiringLeases,
	pendingLeases,
}: LeasesStatCardsProps) {
	const cards = [
		{
			label: "Total Leases",
			value: totalLeases,
			icon: FileText,
			color: "primary",
		},
		{
			label: LEASE_STATUS_LABELS.active,
			value: activeLeases,
			icon: Check,
			color: "success",
		},
		{
			label: EXPIRING_LEASE_LABEL,
			value: expiringLeases,
			icon: AlertTriangle,
			color: "warning",
			// A subset of Active, never beside it (P1-4): Active counts these.
			description: "Included in Active",
		},
		{
			label: LEASE_STATUS_LABELS.pending_signature,
			value: pendingLeases,
			icon: Clock,
			color: "primary",
		},
	] as const;

	// The tiles are the Stat primitive (QA 2026-11-28 S-03): its 32px
	// typography-stat figure, where these drew text-2xl (24px). Each wrapper
	// fills its grid cell and each tile its wrapper, rows held to the top, and
	// every label keeps two lines' height (min-h-10) until the row is 56rem
	// wide, so "Pending Signature", which wraps at 390, leaves the figures in
	// its row on one line (66.2-39 VD-111, part Q), as the tenants row does.
	// The columns step on the row's own width, never the viewport's (the rail
	// changes it): one column until two tiles are 10rem wide, four from where
	// four are (66.2-39 fix round 4, Part 8c).
	return (
		<div className="@container/lease-stats mb-6">
			<div className="grid grid-cols-1 @min-[21rem]/lease-stats:grid-cols-2 @min-[42.5rem]/lease-stats:grid-cols-4 gap-4">
				{cards.map((card) => (
					<div key={card.label} className="h-full">
						<Stat className="h-full content-start">
							<StatLabel className="min-h-10 @4xl/lease-stats:min-h-0">
								{card.label}
							</StatLabel>
							<StatIndicator variant="icon" color={card.color}>
								<card.icon />
							</StatIndicator>
							<StatValue>{card.value}</StatValue>
							{"description" in card && (
								<StatDescription>{card.description}</StatDescription>
							)}
						</Stat>
					</div>
				))}
			</div>
		</div>
	);
}
