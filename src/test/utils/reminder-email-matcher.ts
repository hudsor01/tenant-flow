/**
 * Two readers of plan lines and comparison rows, for the pricing tests.
 *
 * `namesEmail` holds every line with "email", "e-mail" or "inbox" in it,
 * whatever its other words. A test that pins those lines as a closed set
 * ("Starter's only email line is Email support") needs no reminder words, so
 * an email line added in words of its own still fails it. The comparison
 * table, pricing config and /pricing card tests pin their email lines this
 * way.
 *
 * `namesReminderEmail` picks out a line that names a reminder or alert sent
 * by email, from its words: a word starting "email" or "e-mail", or "inbox"
 * anywhere, together with "remind", "alert", "notif", "overdue", "unpaid",
 * "renew" or "expir" anywhere in a word, or the word "late" or "due". It
 * reads words, not meaning, so a wording outside them is missed: its test
 * lists the wordings it catches and the lines it passes over. The pricing
 * config and /pricing card tests pick out Growth's reminder line with it.
 *
 * NOT A BARREL FILE. Declared here, nothing re-exported (CLAUDE.md rule 2).
 */
export function namesEmail(text: string): boolean {
	return /e-?mail|inbox/i.test(text);
}

export function namesReminderEmail(text: string): boolean {
	return (
		/\be-?mail|inbox/i.test(text) &&
		/remind|alert|notif|overdue|unpaid|renew|expir|\b(?:late|due)\b/i.test(text)
	);
}
