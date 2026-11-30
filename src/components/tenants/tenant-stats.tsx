import { AlertCircle, Check, Clock, Users } from "lucide-react";
import { BlurFade } from "#components/ui/blur-fade";
import { BorderBeam } from "#components/ui/border-beam";
import { NumberTicker } from "#components/ui/number-ticker";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import { LEASE_STATUS_LABELS } from "#lib/constants/status-types";

interface TenantStatsProps {
	totalTenants: number;
	activeTenants: number;
	pendingTenants: number;
	endedTenants: number;
}

export function TenantStats({
	totalTenants,
	activeTenants,
	pendingTenants,
	endedTenants,
}: TenantStatsProps) {
	// Each wrapper fills its grid cell and each tile its wrapper, rows held to
	// the top (66.2-39 part M, VD-111). Every label keeps two lines' height
	// (min-h-10) until the row itself is 56rem wide, so the figures in a row
	// share a line whichever labels wrap (part Q). The release keys on the
	// row's width, not the viewport's: with the rail expanded, "Total Tenants"
	// and "Pending Signature" (114.91px) still wrap from 1024 to 1152px, where
	// a release at lg put their figures 20px below their neighbours' (fix
	// round 4, G38). Four columns fit the longest label from 51.5rem. The
	// columns step on the row's width too (Part 8c): one until two tiles are
	// 10rem wide, four from where four are, every tile wider than "1,234".
	// Every figure is neutral (QA 2026-11-29 F34): a 0 read green or orange.
	// The status colour stays on the vivid icon tiles beside the labels.
	return (
		<div className="@container/tenant-stats mb-6">
			<div className="grid grid-cols-1 @min-[21rem]/tenant-stats:grid-cols-2 @min-[42.5rem]/tenant-stats:grid-cols-4 gap-3">
				<BlurFade delay={0.2} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<BorderBeam
							size={80}
							duration={10}
							colorFrom="var(--color-primary)"
							colorTo="color-mix(in oklab, var(--color-primary) 30%, transparent)"
						/>
						<StatLabel className="min-h-10 @4xl/tenant-stats:min-h-0">
							Total Tenants
						</StatLabel>
						<StatValue className="flex items-baseline">
							<NumberTicker value={totalTenants} duration={1000} />
						</StatValue>
						<StatIndicator variant="icon" color="primary">
							<Users />
						</StatIndicator>
						<StatDescription>in your portfolio</StatDescription>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.3} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						<StatLabel className="min-h-10 @4xl/tenant-stats:min-h-0">
							{LEASE_STATUS_LABELS.active}
						</StatLabel>
						<StatValue className="flex items-baseline">
							<NumberTicker value={activeTenants} duration={1000} />
						</StatValue>
						<StatIndicator variant="icon" color="success">
							<Check />
						</StatIndicator>
						<StatDescription>current leases</StatDescription>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.4} className="h-full">
					<Stat className="relative h-full content-start overflow-hidden">
						{pendingTenants > 0 && (
							<BorderBeam
								size={80}
								duration={6}
								colorFrom="var(--color-warning)"
								colorTo="oklch(from var(--color-warning) l c h / 0.3)"
							/>
						)}
						<StatLabel className="min-h-10 @4xl/tenant-stats:min-h-0">
							{LEASE_STATUS_LABELS.pending_signature}
						</StatLabel>
						<StatValue className="flex items-baseline">
							<NumberTicker value={pendingTenants} duration={1000} />
						</StatValue>
						<StatIndicator variant="icon" color="warning">
							<Clock />
						</StatIndicator>
						<StatDescription>awaiting signature</StatDescription>
					</Stat>
				</BlurFade>

				<BlurFade delay={0.5} className="h-full">
					<Stat className="h-full content-start">
						<StatLabel className="min-h-10 @4xl/tenant-stats:min-h-0">
							Ended
						</StatLabel>
						<StatValue className="flex items-baseline">
							<NumberTicker value={endedTenants} duration={1000} />
						</StatValue>
						<StatIndicator variant="icon" color="muted">
							<AlertCircle />
						</StatIndicator>
						<StatDescription>past tenants</StatDescription>
					</Stat>
				</BlurFade>
			</div>
		</div>
	);
}
