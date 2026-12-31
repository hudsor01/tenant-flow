import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { useForgetPayerMutation } from "#hooks/api/use-bank-deposits";
import type { RememberedPayer } from "#lib/bank-import/remembered-payers";
import type { MatchLease } from "#lib/bank-import/suggest-deposit";
import { BANK_ROW } from "./bank-row-line";
import { leaseLabel } from "./match-labels";

/**
 * Whose deposits are suggested for which lease, each removable (REMEMBER-02).
 * Removing one changes nothing already matched, and the next match teaches it
 * again, so it asks for no confirmation.
 */
export function BankPayers({
	payers,
	leases,
}: {
	payers: readonly RememberedPayer[];
	leases: readonly MatchLease[];
}) {
	const forget = useForgetPayerMutation();
	if (payers.length === 0) return null;
	return (
		<Card>
			<CardHeader>
				<CardTitle>Payers remembered</CardTitle>
				<CardDescription>
					Their next deposit is suggested for the same lease. Remove one to stop
					that; what you already matched stays.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<ul className="m-0 list-none divide-y pl-0 [&>li]:mb-0">
					{payers.map((payer) => {
						const lease = leaseLabel(
							leases.find(({ id }) => id === payer.leaseId),
						);
						return (
							<li key={`${payer.leaseId} ${payer.key}`} className={BANK_ROW}>
								<div className="min-w-0">
									<p className="mb-0 font-medium wrap-anywhere">{payer.name}</p>
									<p className="mb-0 text-sm text-muted-foreground wrap-anywhere">
										{lease}
									</p>
								</div>
								<Button
									type="button"
									variant="outline"
									className="shrink-0"
									disabled={forget.isPending}
									aria-label={`Remove: ${payer.name}, ${lease}`}
									onClick={() => forget.mutate(payer)}
								>
									Remove
								</Button>
							</li>
						);
					})}
				</ul>
			</CardContent>
		</Card>
	);
}
