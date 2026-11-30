import { utilityLabel } from "#components/leases/wizard/utility-options";
import { Badge } from "#components/ui/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { formatLeaseMoney } from "#lib/utils/currency";
import type { Lease } from "#types/core";

interface LeaseTermsTabProps {
	lease: Lease;
}

export function LeaseTermsTab({ lease }: LeaseTermsTabProps) {
	const petFees = [
		lease.pet_deposit ? `${formatLeaseMoney(lease.pet_deposit)} deposit` : null,
		lease.pet_rent ? `${formatLeaseMoney(lease.pet_rent)}/mo pet rent` : null,
	].filter((fee): fee is string => fee !== null);
	// A boolean, not the lists' lengths OR-ed together: with both lists empty
	// that is the number 0, which React prints (FIX-01).
	const hasUtilities =
		(lease.utilities_included?.length ?? 0) > 0 ||
		(lease.tenant_responsible_utilities?.length ?? 0) > 0;

	return (
		<Card>
			<CardHeader>
				<CardTitle className="text-base">Lease Terms</CardTitle>
				<CardDescription>Financial and policy details</CardDescription>
			</CardHeader>
			<CardContent className="space-y-6">
				{/* Financial Terms */}
				<section>
					<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
						Financial Terms
					</h3>
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="p-3 rounded-lg border">
							<p className="text-sm text-muted-foreground">Late Fee</p>
							<p className="mb-0 font-medium">
								{/* The fee applies once the grace period ends, as the lease text
								    and the ledger's late status have it. It read the legacy
								    late_fee_days, which nothing sets: "after 0 days". */}
								{lease.late_fee_amount
									? lateFeeTerms(
											lease.late_fee_amount,
											lease.grace_period_days ?? 0,
										)
									: "None"}
							</p>
						</div>
						<div className="p-3 rounded-lg border">
							<p className="text-sm text-muted-foreground">Currency</p>
							<p className="mb-0 font-medium">{lease.rent_currency || "USD"}</p>
						</div>
					</div>
				</section>

				{/* Property Rules */}
				{(lease.pets_allowed !== null || lease.max_occupants !== null) && (
					<section>
						<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
							Property Rules
						</h3>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							{lease.max_occupants !== null && (
								<div className="p-3 rounded-lg border">
									<p className="text-sm text-muted-foreground">Max Occupants</p>
									<p className="mb-0 font-medium">{lease.max_occupants}</p>
								</div>
							)}
							<div className="p-3 rounded-lg border">
								<p className="text-sm text-muted-foreground">Pets</p>
								<p className="mb-0 font-medium">
									{lease.pets_allowed ? "Allowed" : "Not Allowed"}
									{/* The pet deposit and pet rent, whole dollars as the
									    other lease money (QA 2026-11-29 F30); pet rent was
									    shown nowhere on the lease. */}
									{lease.pets_allowed && petFees.length > 0 && (
										<span className="text-muted-foreground">
											{" "}
											({petFees.join(", ")})
										</span>
									)}
								</p>
							</div>
						</div>
					</section>
				)}

				{/* Utilities */}
				{hasUtilities && (
					<section>
						<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
							Utilities
						</h3>
						<div className="space-y-3">
							{lease.utilities_included &&
								lease.utilities_included.length > 0 && (
									<div className="p-3 rounded-lg border">
										<p className="text-sm text-muted-foreground mb-1">
											Included in Rent
										</p>
										<div className="flex flex-wrap gap-1">
											{lease.utilities_included.map((util) => (
												<Badge key={util} variant="secondary">
													{utilityLabel(util)}
												</Badge>
											))}
										</div>
									</div>
								)}
							{lease.tenant_responsible_utilities &&
								lease.tenant_responsible_utilities.length > 0 && (
									<div className="p-3 rounded-lg border">
										<p className="text-sm text-muted-foreground mb-1">
											Tenant Responsible
										</p>
										<div className="flex flex-wrap gap-1">
											{lease.tenant_responsible_utilities.map((util) => (
												<Badge key={util} variant="outline">
													{utilityLabel(util)}
												</Badge>
											))}
										</div>
									</div>
								)}
						</div>
					</section>
				)}

				{/* Disclosures */}
				{lease.property_built_before_1978 === true && (
					<section>
						<h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wide mb-3">
							Disclosures
						</h3>
						<div className="p-3 rounded-lg border bg-warning/5 border-warning/30">
							<p className="mb-0 text-sm font-medium text-warning-text">
								Lead Paint Disclosure
							</p>
							<p className="text-sm text-warning-text mt-1 mb-0">
								Property built before 1978.
								{lease.lead_paint_disclosure_acknowledged
									? " Disclosure acknowledged by tenant."
									: " Acknowledgment pending."}
							</p>
						</div>
					</section>
				)}
			</CardContent>
		</Card>
	);
}

/** "$50 after a 3-day grace period", or "$50, no grace period". */
function lateFeeTerms(amount: number, graceDays: number): string {
	const fee = formatLeaseMoney(amount);
	return graceDays > 0
		? `${fee} after a ${graceDays}-day grace period`
		: `${fee}, no grace period`;
}
