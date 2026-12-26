"use client";

/**
 * The imported rows to review (phase 66.7, BANK-02): deposits against rent,
 * withdrawals against expenses. Tabs once there are both; the only kind there
 * is shows on its own.
 */

import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs";
import { bankDepositQueries } from "#hooks/api/query-keys/bank-deposit-keys";
import { bankWithdrawalQueries } from "#hooks/api/query-keys/bank-withdrawal-keys";
import { BankDeposits } from "./bank-deposits";
import { BankWithdrawals } from "./bank-withdrawals";

/** True until the list says it is empty, so a failed load is still shown. */
const hasRows = (
	list: { review: unknown[]; reviewed: unknown[] } | undefined,
) => !list || list.review.length + list.reviewed.length > 0;

export function BankReview() {
	const deposits = useQuery(bankDepositQueries.list());
	const withdrawals = useQuery(bankWithdrawalQueries.list());
	const showDeposits = hasRows(deposits.data);
	const showWithdrawals = hasRows(withdrawals.data);

	if (!showDeposits) return showWithdrawals ? <BankWithdrawals /> : null;
	if (!showWithdrawals) return <BankDeposits />;
	const waiting = (total: number | undefined) => (total ? ` (${total})` : "");
	return (
		<Tabs defaultValue="deposits" className="gap-4">
			<TabsList>
				<TabsTrigger value="deposits">
					{`Deposits${waiting(deposits.data?.reviewTotal)}`}
				</TabsTrigger>
				<TabsTrigger value="withdrawals">
					{`Withdrawals${waiting(withdrawals.data?.reviewTotal)}`}
				</TabsTrigger>
			</TabsList>
			<TabsContent value="deposits">
				<BankDeposits />
			</TabsContent>
			<TabsContent value="withdrawals">
				<BankWithdrawals />
			</TabsContent>
		</Tabs>
	);
}
