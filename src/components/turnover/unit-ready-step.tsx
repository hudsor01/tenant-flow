"use client";

import Link from "next/link";
import { Button } from "#components/ui/button";
import type { LeaseDetailRow } from "#hooks/api/query-keys/lease-keys";
import {
	useFinishTurnoverMutation,
	useStartTurnoverMutation,
} from "#hooks/api/use-unit-turnover";
import { unitStatusLabel } from "#lib/constants/status-types";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import {
	openSteps,
	type TurnoverProgress,
	type UnitTurnover,
} from "#lib/turnover/turnover-steps";
import { TurnoverStep } from "./turnover-step";

/** The last step: mark the unit ready, then rent it again. */
export function UnitReadyStep({
	lease,
	turnover,
	unitStatus,
	progress,
}: {
	lease: LeaseDetailRow;
	turnover: UnitTurnover;
	unitStatus: string | null;
	progress: TurnoverProgress;
}) {
	const finish = useFinishTurnoverMutation(lease.id);
	const reopen = useStartTurnoverMutation(lease.id);
	const remaining = openSteps(progress);
	const status = unitStatus
		? `The unit shows as ${unitStatusLabel(unitStatus)}.`
		: "";

	if (turnover.readyAt) {
		const newLease = new URLSearchParams({
			...(lease.unit ? { property: lease.unit.property_id } : {}),
			unit: lease.unit_id,
		});
		return (
			<TurnoverStep
				number={5}
				title="Unit ready"
				done
				action={
					<Button
						variant="outline"
						size="sm"
						onClick={() => reopen.mutate(lease.id)}
						disabled={reopen.isPending}
					>
						Reopen
					</Button>
				}
				details={
					<div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
						<Button asChild size="sm">
							<Link href={`/leases/new?${newLease}`}>Add new lease</Link>
						</Button>
						<Button asChild variant="outline" size="sm">
							<Link href="/applications">Get an application link</Link>
						</Button>
					</div>
				}
			>
				Marked ready {formatDate(turnover.readyAt)}. {status}
			</TurnoverStep>
		);
	}

	return (
		<TurnoverStep
			number={5}
			title="Unit ready"
			done={false}
			action={
				<Button
					size="sm"
					onClick={() => finish.mutate(lease.id)}
					disabled={finish.isPending}
				>
					{finish.isPending ? "Saving..." : "Mark unit ready"}
				</Button>
			}
		>
			{remaining > 0
				? `${formatCount(remaining, "step")} still open. You can mark it ready anyway. `
				: "Every step is done. "}
			{lease.lease_status === "active"
				? "The lease is still active, so the unit stays occupied until it ends."
				: status}
		</TurnoverStep>
	);
}
