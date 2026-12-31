/**
 * Who pays for which lease, learned from the deposits the owner matched
 * (REMEMBER-01). It is read from those matches each time, so undoing a match,
 * or reversing its payment, takes back what it taught.
 *
 * A payer is what is left of the bank's description without its numbers and
 * the words every deposit has. A description with nothing left ("MOBILE
 * DEPOSIT", "PAYPAL TRANSFER") names nobody and teaches nothing.
 */

import { partyKey, partyName, partyParts } from "./party";
import { wordsOf } from "./review-row";

/** A deposit already matched to a lease. */
export interface MatchedDeposit {
	id: string;
	leaseId: string;
	description: string;
}

export interface RememberedPayer {
	key: string;
	/** As the latest deposit named them. */
	name: string;
	leaseId: string;
	/** The deposits that taught it, to forget them by. */
	depositIds: string[];
}

/** How the money came and what it was for, not who sent it. */
const NOT_A_PAYER = new Set(
	(
		"account acct ach app atm bank branch cash cashapp cashout check checking chk co com conf confirmation counter credit " +
		"deposit deposits dep des direct edeposit electronic for from funds id incoming indn instant " +
		"memo mobile money of on online payment payments paypal pmt ppd received ref reference remote " +
		"rent rental sav savings square stripe teller the to trace transaction transfer venmo via web wire xfer zelle " +
		"jan january feb february mar march apr april may jun june jul july aug august " +
		"sep sept september oct october nov november dec december"
	).split(" "),
);
/** A payer named by less than this is too often part of something else. */
const SHORTEST_PAYER = 3;

/** "PAT" is a first name; "LLC" is not one. */
const isName = (part: string) => part.length > 2 && /[AEIOUY]/.test(part);

/** Who sent the deposit, or null when the bank named nobody. */
function payerOf(description: string): { key: string; name: string } | null {
	const parts = partyParts(description, NOT_A_PAYER, /[\s:*]+/);
	const key = partyKey(parts);
	return wordsOf(key).some((word) => word.length >= SHORTEST_PAYER)
		? { key, name: partyName(parts, isName) }
		: null;
}

/** One entry for each payer and lease, by name. `matched`: the latest first. */
export function rememberPayers(
	matched: readonly MatchedDeposit[],
): RememberedPayer[] {
	const payers = new Map<string, RememberedPayer>();
	for (const { id, leaseId, description } of matched) {
		const payer = payerOf(description);
		if (!payer) continue;
		const entry = `${leaseId} ${payer.key}`;
		const known = payers.get(entry);
		if (known) known.depositIds.push(id);
		else payers.set(entry, { ...payer, leaseId, depositIds: [id] });
	}
	return [...payers.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The leases this deposit's payer has paid for before. */
export function leasesPaidBefore(
	description: string,
	payers: readonly RememberedPayer[],
): ReadonlySet<string> {
	const key = payerOf(description)?.key;
	return new Set(
		payers.filter((payer) => payer.key === key).map(({ leaseId }) => leaseId),
	);
}
