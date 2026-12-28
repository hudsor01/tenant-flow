"use client";

/**
 * A lease's turnover checklist (phase 72): move-out day, inspection, repairs,
 * deposit, unit ready. Each step reads and opens the feature that already does
 * that job. Nothing here waits on anything else.
 */

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DepositCard } from "#components/deposits/deposit-card";
import { MovedOutDialog } from "#components/deposits/moved-out-dialog";
import { INSPECTION_STATUS_LABELS } from "#components/inspections/inspection-labels";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { Button } from "#components/ui/button";
import { Card, CardContent } from "#components/ui/card";
import { Skeleton } from "#components/ui/skeleton";
import { depositQueries } from "#hooks/api/query-keys/deposit-keys";
import {
	type LeaseDetailRow,
	leaseQueries,
} from "#hooks/api/query-keys/lease-keys";
import { turnoverQueries } from "#hooks/api/query-keys/unit-turnover-keys";
import { useCreateInspection } from "#hooks/api/use-inspection-mutations";
import { useStartTurnoverMutation } from "#hooks/api/use-unit-turnover";
import { useLocalToday } from "#hooks/use-local-today";
import { formatDate } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { toLedgerScale } from "#lib/ledger/ledger-math";
import {
	canTurnOver,
	type TurnoverOverview,
	turnoverProgress,
} from "#lib/turnover/turnover-steps";
import { formatCurrency } from "#lib/utils/currency";
import { RepairsStep } from "./repairs-step";
import { TurnoverStep } from "./turnover-step";
import { UnitReadyStep } from "./unit-ready-step";

export function UnitTurnover({ leaseId }: { leaseId: string }) {
	const lease = useQuery(leaseQueries.detail(leaseId));
	const overview = useQuery(turnoverQueries.overview(leaseId));
	const queries = [lease, overview];

	// The previous lease's data stands in while another one loads.
	if (queries.some((query) => query.isError && !query.data)) {
		return (
			<OwnerErrorBox
				title="Error Loading Turnover"
				message="We couldn't load this turnover. Refresh the page to try again."
			/>
		);
	}
	if (
		!lease.data ||
		!overview.data ||
		queries.some((query) => query.isPlaceholderData)
	) {
		return (
			<div role="status" aria-label="Loading turnover">
				<Skeleton className="h-96 w-full" />
			</div>
		);
	}
	return <TurnoverContent lease={lease.data} overview={overview.data} />;
}

function TurnoverContent({
	lease,
	overview,
}: {
	lease: LeaseDetailRow;
	overview: TurnoverOverview;
}) {
	const start = useStartTurnoverMutation(lease.id);
	const place = [
		lease.unit?.property?.name,
		formatUnitLabel(lease.unit?.unit_number),
	]
		.filter(Boolean)
		.join(" · ");
	const heading = (
		<p className="mb-0 flex flex-wrap gap-x-3">
			<Link
				href={`/leases/${lease.id}`}
				className="text-primary-text underline decoration-current"
			>
				{place || "View lease"}
			</Link>
			{lease.tenant?.name ? (
				<span className="text-muted-foreground">{lease.tenant.name}</span>
			) : null}
		</p>
	);

	if (!canTurnOver(lease.lease_status)) {
		return (
			<div className="flex flex-col gap-4">
				{heading}
				<p className="mb-0 text-muted-foreground">
					A turnover starts once a tenant has a lease to move out of.
				</p>
			</div>
		);
	}

	if (!overview.turnover) {
		return (
			<div className="flex flex-col gap-4">
				{heading}
				<Card className="max-w-2xl">
					<CardContent className="flex flex-col items-start gap-4">
						<p className="mb-0">
							A checklist for this unit: the move-out day, an inspection, the
							repairs it turns up, the deposit, then ready to rent.
						</p>
						<p className="mb-0 text-sm text-muted-foreground">
							{lease.lease_status === "active"
								? "The unit stays occupied while the lease is active. When the lease ends, it shows as Maintenance until you mark it ready."
								: "The unit shows as Maintenance until you mark it ready."}{" "}
							Do the steps in any order, and skip any you don't need.
						</p>
						<Button
							onClick={() => start.mutate(lease.id)}
							disabled={start.isPending}
						>
							{start.isPending ? "Starting..." : "Start Turnover"}
						</Button>
					</CardContent>
				</Card>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-4">
			{heading}
			<TurnoverSteps
				lease={lease}
				overview={overview}
				turnover={overview.turnover}
			/>
		</div>
	);
}

function TurnoverSteps({
	lease,
	overview,
	turnover,
}: {
	lease: LeaseDetailRow;
	overview: TurnoverOverview;
	turnover: NonNullable<TurnoverOverview["turnover"]>;
}) {
	const router = useRouter();
	const today = useLocalToday();
	const createInspection = useCreateInspection();
	const entries = useQuery(depositQueries.entries(lease.id));
	const moveOut = useQuery(depositQueries.moveOut(lease.id));
	const [movedOutOpen, setMovedOutOpen] = useState(false);

	const { inspection } = overview;
	const propertyId = lease.unit?.property_id ?? null;
	const agreed = lease.security_deposit ?? 0;
	const held = toLedgerScale(
		(entries.data ?? []).reduce((sum, entry) => sum + entry.amount, 0),
	);
	const movedOutOn = moveOut.data?.movedOutOn ?? null;
	const tenantDay = moveOut.data?.tenantMoveOutDate ?? "";
	const progress = turnoverProgress({
		inspection,
		movedOutOn,
		depositAgreed: agreed,
		depositEntries: entries.data?.length ?? 0,
		depositHeld: held,
	});

	const startInspection = () => {
		if (!propertyId) return;
		createInspection.mutate(
			{
				lease_id: lease.id,
				property_id: propertyId,
				unit_id: lease.unit_id,
				inspection_type: "move_out",
				scheduled_date: null,
			},
			{ onSuccess: (created) => router.push(`/inspections/${created.id}`) },
		);
	};

	return (
		<div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
			<ol className="m-0 flex list-none flex-col gap-4 pl-0 lg:col-span-2 [&>li]:mb-0">
				<TurnoverStep
					number={1}
					title="Move-out day"
					done={progress.movedOut}
					action={
						<Button
							variant="outline"
							size="sm"
							onClick={() => setMovedOutOpen(true)}
							disabled={!moveOut.data}
						>
							{movedOutOn ? "Change day" : "Set day"}
						</Button>
					}
				>
					{moveOut.isError && !moveOut.data
						? "We couldn't load the move-out day."
						: movedOutOn
							? `Moved out ${formatDate(movedOutOn)}.`
							: "Some states count the deposit deadline from this day."}
				</TurnoverStep>
				<TurnoverStep
					number={2}
					title="Move-out inspection"
					done={progress.inspected}
					action={
						inspection ? (
							<Button asChild variant="outline" size="sm">
								<Link href={`/inspections/${inspection.id}`}>
									Open inspection
								</Link>
							</Button>
						) : (
							<Button
								variant="outline"
								size="sm"
								onClick={startInspection}
								disabled={createInspection.isPending || !propertyId}
							>
								{createInspection.isPending
									? "Creating..."
									: "Start inspection"}
							</Button>
						)
					}
				>
					{inspection
						? `${INSPECTION_STATUS_LABELS[inspection.status]}.`
						: "Rate each room, with notes and photos."}
				</TurnoverStep>
				<RepairsStep
					lease={lease}
					inspection={inspection}
					done={progress.repaired}
					held={held}
				/>
				<TurnoverStep number={4} title="Deposit" done={progress.depositSettled}>
					{entries.isError && !entries.data
						? "We couldn't load the deposit."
						: held > 0
							? `You hold ${formatCurrency(held)}. Record what you keep and what you return under Security deposit, then save the deposit letter to the lease's documents.`
							: progress.depositSettled
								? "Nothing left to return."
								: "No deposit is recorded for this lease yet. Record it under Security deposit."}
				</TurnoverStep>
				<UnitReadyStep
					lease={lease}
					turnover={turnover}
					unitStatus={overview.unitStatus}
					progress={progress}
				/>
			</ol>
			<DepositCard
				leaseId={lease.id}
				agreedDeposit={agreed}
				propertyId={propertyId}
				propertyState={lease.unit?.property?.state ?? null}
			/>
			<MovedOutDialog
				leaseId={lease.id}
				open={movedOutOpen}
				onOpenChange={setMovedOutOpen}
				// A move-out still to come is not a day the tenant moved out.
				movedOutOn={movedOutOn ?? (tenantDay <= today ? tenantDay : "")}
			/>
		</div>
	);
}
