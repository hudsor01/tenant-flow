/**
 * The security deposit letter (66.6 DEP-03, 66.6-CONTEXT D-13): what was
 * received, each deduction, and what was returned. One `DepositLetterData`
 * feeds this HTML and the dialog's preview; generate-pdf renders the HTML.
 *
 * It is an accounting from the owner. It states
 * no return deadline, gives no legal advice, claims no compliance and names no
 * product: the state's rule is for the owner, on the deposit card. The hex colors style a print document, not the app. Every
 * interpolated value goes through `escapeHtml`.
 */
import { escapeHtml } from "#lib/escape-html";
import { formatDate } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";

export interface DepositLetterLine {
	/** The entry's id: a row key, not printed. */
	id: string;
	label: string;
	/** YYYY-MM-DD */
	date: string;
	/** Positive dollars. */
	amount: number;
}

export interface DepositLetterData {
	/** The owner-local day, YYYY-MM-DD. */
	letterDate: string;
	tenantName: string;
	propertyAddress: string;
	ownerName: string | null;
	ownerEmail: string;
	/** YYYY-MM-DD, when recorded. */
	movedOutOn: string | null;
	received: number;
	deductions: DepositLetterLine[];
	totalDeducted: number;
	returns: DepositLetterLine[];
	totalReturned: number;
	/** What is neither kept nor returned yet. */
	balance: number;
	/** The owner's optional note, "" when empty. */
	note: string;
}

export const DEPOSIT_LETTER_TITLE = "Security Deposit Statement";
export const DEPOSIT_LETTER_DISCLAIMER =
	"This letter is an accounting of the security deposit. It is not legal advice.";

const STYLE = `
    body { font-family: 'Helvetica Neue', Arial, sans-serif; margin: 48px; color: #222; line-height: 1.6; }
    h1 { font-size: 22px; margin-bottom: 4px; border-bottom: 2px solid #222; padding-bottom: 8px; }
    .meta { color: #666; font-size: 13px; margin-bottom: 32px; }
    .section { margin-bottom: 20px; font-size: 14px; overflow-wrap: anywhere; }
    .lines { border-collapse: collapse; margin: 16px 0; font-size: 14px; width: 100%; }
    .lines td, .lines th { border: 1px solid #ccc; padding: 8px 12px; text-align: left; overflow-wrap: anywhere; }
    .lines th { background: #f4f4f4; }
    .lines tr { page-break-inside: avoid; }
    .lines .money, .lines .date { white-space: nowrap; }
    .lines .money { text-align: right; font-variant-numeric: tabular-nums; }
    .lines .total td { font-weight: 700; }
    .disclaimer { margin-top: 40px; font-size: 12px; color: #666; }
`;

const longDate = (ymd: string): string => formatDate(ymd, { style: "long" });

interface DepositLetterRow {
	id: string;
	label: string;
	/** YYYY-MM-DD, or "" on a total. */
	date: string;
	/** Dollars; a deduction is negative. */
	amount: number;
	isTotal: boolean;
}

/** The letter's table, for the PDF and the preview alike. */
export function depositLetterRows(data: DepositLetterData): DepositLetterRow[] {
	const total = (id: string, label: string, amount: number) => ({
		id,
		label,
		date: "",
		amount,
		isTotal: true,
	});
	const line = (entry: DepositLetterLine, sign: 1 | -1) => ({
		...entry,
		amount: sign * entry.amount,
		isTotal: false,
	});
	return [
		total("received", "Security deposit received", data.received),
		...data.deductions.map((entry) => line(entry, -1)),
		...(data.deductions.length > 0
			? [total("deducted", "Total deductions", -data.totalDeducted)]
			: []),
		...data.returns.map((entry) => line(entry, 1)),
		// One return is its own total.
		...(data.returns.length === 1
			? []
			: [total("returned", "Total returned to you", data.totalReturned)]),
		...(data.balance > 0
			? [total("balance", "Balance not yet returned", data.balance)]
			: []),
	];
}

function rowHtml(row: DepositLetterRow): string {
	const date = row.date ? longDate(row.date) : "";
	return `<tr${row.isTotal ? ' class="total"' : ""}><td>${escapeHtml(row.label)}</td><td class="date">${escapeHtml(date)}</td><td class="money">${escapeHtml(formatCurrency(row.amount))}</td></tr>`;
}

export function buildDepositLetterHtml(data: DepositLetterData): string {
	const signer = data.ownerName?.trim() || data.ownerEmail;
	const rows = depositLetterRows(data).map(rowHtml);
	const info = [
		["To", data.tenantName],
		["Property", data.propertyAddress],
		["Moved out", data.movedOutOn ? longDate(data.movedOutOn) : ""],
		["From", signer],
		["Contact", data.ownerEmail],
	]
		.filter(([, value]) => value)
		.map(
			([label = "", value = ""]) =>
				`<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`,
		);
	// Escape first, then turn each line break into <br>.
	const note = escapeHtml(data.note.trim()).replace(/\r\n|\r|\n/g, "<br>");

	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${DEPOSIT_LETTER_TITLE}</title>
  <style>${STYLE}  </style>
</head>
<body>
  <h1>${DEPOSIT_LETTER_TITLE}</h1>
  <p class="meta">Date: ${escapeHtml(longDate(data.letterDate))}</p>
  <div class="section">
    ${info.join("\n    ")}
  </div>
  <table class="lines">
    <thead>
      <tr><th>Description</th><th>Date</th><th class="money">Amount</th></tr>
    </thead>
    <tbody>
      ${rows.join("\n      ")}
    </tbody>
  </table>
${note ? `  <div class="section"><p>${note}</p></div>\n` : ""}  <div class="section"><p>Sincerely,<br>${escapeHtml(signer)}</p></div>
  <p class="disclaimer">${DEPOSIT_LETTER_DISCLAIMER}</p>
</body>
</html>`;
}
