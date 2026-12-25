/**
 * The basis the balance sheet, income statement and cash flow are presented
 * on, as their screens and exports state it (66.2-39 fix round 1, part P).
 * One copy: each statement page renders it (StatementBasisNote), each CSV
 * writes it under STATEMENT_BASIS_HEADING, and the two generated reports built
 * from the income statement and the cash flow (the executive summary and the
 * financial performance report) close with it as a section of its own, one
 * paragraph per entry, in their PDF and XLSX. An entry is a sentence or two.
 *
 * What it states, from the builders in src/hooks/api/query-keys/financial-keys.ts
 * as part N left them (no investing section, no line without a source):
 *  - Cash is the rent ledger's collectedTotal: money recorded as received, not
 *    a bank balance, and nothing is drawn from it;
 *  - the data model records no account an expense was paid from, so the cash
 *    flow carries each expense in again under Financing as "Owner Funds for
 *    Expenses" and the balance sheet adds it to Owner Capital;
 *  - deposits held are an asset and the same liability, and the cash flow's
 *    balances are Cash and deposits held together (66.6 DEP-04);
 *  - the income statement's revenue is the ledger's charges by entry date, net
 *    of reversals and credits; opening balances are not revenue, they are in
 *    Owner Capital; deposit money kept is its own line.
 */
export const STATEMENT_BASIS_HEADING = "Basis of Presentation";

export const STATEMENT_BASIS_NOTE: readonly string[] = [
	"Cash is what your rent ledger records as received, plus deposit money you kept for reasons other than rent owed.",
	"Security deposits you hold are listed apart from cash and as money you owe tenants. The cash flow's balances include them.",
	"TenantFlow doesn't record which account paid an expense, so expenses are shown as paid from your own funds: the cash flow's Owner Funds for Expenses line and the balance sheet's Owner Capital.",
	"The income statement counts each charge in the period it was entered, net of reversals and credits. Opening balances are carried in Owner Capital.",
	"Deposit money you keep is income on the day you keep it. Rent paid from a deposit counts once, as rent charged.",
];
