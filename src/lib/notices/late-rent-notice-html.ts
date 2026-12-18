/**
 * The late notice document (66.5 ROLL-03; D-15, D-16, D-27, D-31; UI-SPEC
 * S7). One `LateNoticeData` object feeds both this HTML and the dialog's
 * React preview; generate-pdf (Mode 2) renders the HTML to the PDF the owner
 * saves, downloads or emails. Rendering is ungated on every plan.
 *
 * Its heading is "Notice of Late Rent" when a rent line on it is late and
 * "Notice of Unpaid Balance" otherwise (`lateNoticeHeading`, 66.5 review
 * cycle 5): the ledger counts a late fee or an owner-added charge as late
 * too, and a notice whose late lines are only those must not tell the tenant
 * their rent is late.
 *
 * It is a courtesy reminder from the owner (D-15): it states the unpaid lines
 * due on or before the notice date and the total it is given (D-31, never
 * recomputed here), words the late fee as a lease term through
 * `lateFeeTerms` and `grace_period_days` (D-27), and names only the owner as
 * the contact. It must carry no cure deadline, no termination or eviction
 * wording, no statute citation, no link and no product name; the test scans
 * the output for each.
 *
 * It lives in src/lib, outside the design-token drift scan of src/app and
 * src/components (RESEARCH Pitfall 11): the hex colors below style a print
 * document that Stirling renders, not the app. Every interpolated value goes
 * through `escapeHtml`; the note's line breaks become <br> only after it.
 */
import { escapeHtml } from "#lib/escape-html";
import { formatDate } from "#lib/formatters/date";
import { lateFeeTerms } from "#lib/ledger/late-fee-terms";
import { formatCurrency } from "#lib/utils/currency";

/** One unpaid charge (or credit) the notice lists. Money is dollars. */
export interface LateNoticeLine {
	description: string;
	/** YYYY-MM-DD */
	dueDate: string;
	/** Dollars; a credit is negative. */
	amount: number;
	/** Dollars still unpaid on the line. */
	unpaid: number;
}

export interface LateNoticeData {
	/** The owner-local day, YYYY-MM-DD. */
	noticeDate: string;
	tenantName: string;
	/** The street address line. */
	propertyAddress: string;
	/** `formatUnitLabel` output, or null for none. */
	unitLabel: string | null;
	/** The profile's full name; null or empty lets `ownerEmail` stand in. */
	ownerName: string | null;
	ownerEmail: string;
	/** Only lines due on or before `noticeDate` (D-31). */
	lines: readonly LateNoticeLine[];
	/** The sum of the listed lines' unpaid amounts (D-31); rendered as given. */
	totalOwed: number;
	/**
	 * True when a non-voided rent line on the notice is late by the ledger's
	 * rule (its `late_after` has passed with money left on it); it names the
	 * notice late rent, else an unpaid balance.
	 */
	rentIsLate: boolean;
	/** Present only when the lease sets `late_fee_amount`. */
	lateFee: { amount: number; graceDays: number } | null;
	/** The owner's optional note, "" when empty. */
	note: string;
}

const STYLE = `
    body { font-family: 'Helvetica Neue', Arial, sans-serif; margin: 48px; color: #222; line-height: 1.6; }
    h1 { font-size: 22px; margin-bottom: 4px; border-bottom: 2px solid #222; padding-bottom: 8px; }
    h2 { font-size: 14px; font-weight: 700; margin: 24px 0 4px; }
    .meta { color: #666; font-size: 13px; margin-bottom: 32px; }
    .section { margin-bottom: 20px; font-size: 14px; }
    .charges { border-collapse: collapse; margin: 16px 0; font-size: 14px; width: 100%; }
    .charges td, .charges th { border: 1px solid #ccc; padding: 8px 12px; text-align: left; }
    .charges th { background: #f4f4f4; }
    .charges .money { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .charges tfoot td { font-weight: 700; }
    .disclaimer { margin-top: 40px; font-size: 12px; color: #666; }
`;

const longDate = (ymd: string): string => formatDate(ymd, { style: "long" });

/** The document's heading: its PDF title and h1, and the preview's heading. */
export function lateNoticeHeading(data: Pick<LateNoticeData, "rentIsLate">) {
	return data.rentIsLate ? "Notice of Late Rent" : "Notice of Unpaid Balance";
}

/** Escape first, then turn each line break into <br>. */
function noteHtml(note: string): string {
	return escapeHtml(note.trim()).replace(/\r\n|\r|\n/g, "<br>");
}

function lineRow(line: LateNoticeLine): string {
	return `<tr><td>${escapeHtml(line.description)}</td><td>${escapeHtml(longDate(line.dueDate))}</td><td class="money">${escapeHtml(formatCurrency(line.amount))}</td><td class="money">${escapeHtml(formatCurrency(line.unpaid))}</td></tr>`;
}

export function buildLateNoticeHtml(data: LateNoticeData): string {
	const ownerName = data.ownerName?.trim() ?? "";
	const hasName = ownerName.length > 0;
	const signer = hasName ? ownerName : data.ownerEmail;
	const date = longDate(data.noticeDate);
	const unitLabel = data.unitLabel?.trim() ?? "";
	const property = unitLabel
		? `${data.propertyAddress}, ${unitLabel}`
		: data.propertyAddress;

	const contactLine = hasName
		? `\n    <p><strong>Contact:</strong> ${escapeHtml(data.ownerEmail)}</p>`
		: "";
	const contactSentence = hasName
		? `Please contact ${escapeHtml(ownerName)} at ${escapeHtml(data.ownerEmail)} to arrange payment.`
		: `Please contact ${escapeHtml(data.ownerEmail)} to arrange payment.`;
	const feeBlock = data.lateFee
		? `\n  <div class="section">\n    <p>Your lease provides for a late fee of ${escapeHtml(lateFeeTerms(data.lateFee.amount, data.lateFee.graceDays))}.</p>\n  </div>\n`
		: "";
	const noteBlock = data.note.trim()
		? `\n  <div class="section">\n    <p><strong>Note from ${escapeHtml(signer)}:</strong><br>${noteHtml(data.note)}</p>\n  </div>\n`
		: "";
	const heading = escapeHtml(lateNoticeHeading(data));

	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${heading}</title>
  <style>${STYLE}  </style>
</head>
<body>
  <h1>${heading}</h1>
  <p class="meta">Date: ${escapeHtml(date)}</p>

  <div class="section">
    <p><strong>To:</strong> ${escapeHtml(data.tenantName)}</p>
    <p><strong>Property:</strong> ${escapeHtml(property)}</p>
    <p><strong>From:</strong> ${escapeHtml(signer)}</p>${contactLine}
  </div>

  <div class="section">
    <p>Our records show the following unpaid balance under your lease as of ${escapeHtml(date)}.</p>
  </div>

  <table class="charges">
    <thead>
      <tr><th>Description</th><th>Due date</th><th class="money">Amount</th><th class="money">Unpaid</th></tr>
    </thead>
    <tbody>
      ${data.lines.map(lineRow).join("\n      ")}
    </tbody>
    <tfoot>
      <tr><td colspan="3">Total owed</td><td class="money">${escapeHtml(formatCurrency(data.totalOwed))}</td></tr>
    </tfoot>
  </table>
${feeBlock}${noteBlock}
  <h2>How to pay</h2>
  <div class="section">
    <p>${contactSentence} If you have already made this payment, thank you, and please disregard this notice.</p>
  </div>

  <div class="section">
    <p>Sincerely,<br>${escapeHtml(signer)}</p>
  </div>

  <p class="disclaimer">This is a reminder of an unpaid balance under your lease. It is not a legal notice.</p>
</body>
</html>`;
}
