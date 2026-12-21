/**
 * The colour of a cost figure: an expense total, money out, late fees charged,
 * a liability (fix list P2-5). A cost that shows as zero is neutral, so "$0.00"
 * of expenses or late fees never reads as a problem in red; red is kept for an
 * amount that is really owed or spent. Zero is judged at the cent, the
 * precision the figure is printed at.
 */
const isCost = (amount: number): boolean => Math.round(amount * 100) > 0;

/** The figure's text class: the AA red companion for a cost, none for zero. */
export const costTextClass = (amount: number): string =>
	isCost(amount) ? "text-destructive-text" : "";

/** The `StatIndicator` colour beside the figure: red for a cost, muted for zero. */
export const costIndicatorColor = (
	amount: number,
): "destructive" | "default" => (isCost(amount) ? "destructive" : "default");
