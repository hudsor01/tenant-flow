/**
 * Currency and price formatting utilities for consistent display across the application
 * Consolidates multiple formatPrice implementations into a single shared utility
 */

import { assertNever } from "#lib/assert-never";

export type PriceInterval = "monthly" | "annual" | "month" | "year";
export type CurrencyCode = "USD" | "EUR" | "GBP" | "CAD" | "AUD";

export interface CurrencyFormatOptions {
	locale?: string;
	currency?: CurrencyCode;
	minimumFractionDigits?: number;
	maximumFractionDigits?: number;
	compact?: boolean;
}

export interface PriceFormatOptions extends CurrencyFormatOptions {
	interval?: PriceInterval;
	showInterval?: boolean;
	fromCents?: boolean;
}

/**
 * Core currency formatter with flexible options
 */
export const formatCurrency = (
	amount: number,
	options: CurrencyFormatOptions = {},
): string => {
	const {
		locale = "en-US",
		currency = "USD",
		minimumFractionDigits = 2,
		maximumFractionDigits = 2,
		compact = false,
	} = options;

	const formatter = new Intl.NumberFormat(locale, {
		style: "currency",
		currency,
		minimumFractionDigits,
		maximumFractionDigits,
		notation: compact ? "compact" : "standard",
		compactDisplay: "short",
	});

	return formatter.format(amount);
};

/**
 * Lease money (rent, deposits, late fee, pet deposit and pet rent) as it is
 * stored: `integer` whole dollars, so "$1,450", never "$1,450.00" (QA
 * 2026-11-29 F30). An amount with a fraction, which only a figure still being
 * typed or derived from one can have, keeps its cents rather than rounding
 * away a difference. Ledger amounts are `numeric` dollars with cents: they
 * use `formatCurrency`.
 */
export const formatLeaseMoney = (amount: number): string =>
	Number.isInteger(amount)
		? formatCurrency(amount, {
				minimumFractionDigits: 0,
				maximumFractionDigits: 0,
			})
		: formatCurrency(amount);

/**
 * An amount rounded to the dollar, a rounded-away negative folded to zero so
 * it never prints as "-$0". The number a card's count-up is given.
 */
export const toWholeDollars = (amount: number): number => {
	const rounded = Math.round(amount);
	return rounded === 0 ? 0 : rounded;
};

/**
 * Money on a card or KPI tile: whole dollars, "$3,401" (fix list P2-9). The
 * one policy: cards and tiles use this, ledgers, statements and tables keep
 * cents with `formatCurrency`, and only a chart axis is compact
 * (`formatCompactCurrency`).
 */
export const formatWholeDollars = (amount: number): string =>
	formatCurrency(toWholeDollars(amount), {
		minimumFractionDigits: 0,
		maximumFractionDigits: 0,
	});

/**
 * An amount the owner typed into a number field, as dollars: `formatCurrency`
 * when the text is a number, and the text as typed otherwise, so an empty
 * field stays empty instead of reading "$0.00".
 */
export const formatTypedAmount = (raw: string): string => {
	const trimmed = raw.trim();
	const amount = Number(trimmed);
	return trimmed === "" || !Number.isFinite(amount)
		? trimmed
		: formatCurrency(amount);
};

/**
 * Format a cents value as currency (divides by 100 first)
 * Use for values stored in cents (e.g., Stripe amounts)
 */
export const formatCents = (
	cents: number,
	options?: CurrencyFormatOptions,
): string => formatCurrency(cents / 100, options);

/**
 * Format price with special handling for Free/Custom and intervals
 * Consolidates all formatPrice implementations across the codebase
 */
export const formatPrice = (
	amount: number,
	options: PriceFormatOptions = {},
): string => {
	const {
		interval,
		showInterval = true,
		fromCents = false,
		currency = "USD",
		minimumFractionDigits,
		maximumFractionDigits,
		...formatOptions
	} = options;

	// Handle special values
	if (amount === 0) {
		return "Free";
	}
	if (amount === -1) {
		return "Custom";
	}

	// Convert from cents if needed
	const dollarAmount = fromCents ? amount / 100 : amount;

	// Determine fraction digits based on amount if not specified
	const shouldShowDecimals = fromCents
		? amount % 100 !== 0
		: dollarAmount % 1 !== 0;
	const finalMinFractionDigits =
		minimumFractionDigits ?? (shouldShowDecimals ? 2 : 0);
	const finalMaxFractionDigits =
		maximumFractionDigits ?? (shouldShowDecimals ? 2 : 0);

	// Format the currency
	const formatted = formatCurrency(dollarAmount, {
		currency,
		minimumFractionDigits: finalMinFractionDigits,
		maximumFractionDigits: finalMaxFractionDigits,
		...formatOptions,
	});

	// Add interval suffix if requested
	if (showInterval && interval) {
		const suffix = getIntervalSuffix(interval);
		return `${formatted}${suffix}`;
	}

	return formatted;
};

/**
 * Get interval suffix for pricing display
 */
export const getIntervalSuffix = (interval: PriceInterval): string => {
	switch (interval) {
		case "monthly":
		case "month":
			return "/mo";
		case "annual":
		case "year":
			return "/yr";
		default:
			return assertNever(interval, "getIntervalSuffix");
	}
};

/**
 * Format large numbers with K, M, B suffixes
 */
export const formatCompactCurrency = (
	amount: number,
	currency: CurrencyCode = "USD",
): string => {
	return formatCurrency(amount, {
		compact: true,
		minimumFractionDigits: 0,
		maximumFractionDigits: 1,
		currency,
	});
};

/**
 * Format percentage with consistent styling
 */
export const formatPercentage = (
	value: number,
	options: {
		minimumFractionDigits?: number;
		maximumFractionDigits?: number;
	} = {},
): string => {
	const { minimumFractionDigits = 0, maximumFractionDigits = 1 } = options;

	const formatter = new Intl.NumberFormat("en-US", {
		style: "percent",
		minimumFractionDigits,
		maximumFractionDigits,
	});

	return formatter.format(value / 100);
};

/**
 * Format numbers with thousand separators
 */
export const formatNumber = (
	value: number,
	options: {
		minimumFractionDigits?: number;
		maximumFractionDigits?: number;
		compact?: boolean;
	} = {},
): string => {
	const {
		minimumFractionDigits = 0,
		maximumFractionDigits = 0,
		compact = false,
	} = options;

	const formatter = new Intl.NumberFormat("en-US", {
		minimumFractionDigits,
		maximumFractionDigits,
		notation: compact ? "compact" : "standard",
		compactDisplay: "short",
	});

	return formatter.format(value);
};

/**
 * Format currency change with proper +/- indicators
 */
export const formatCurrencyChange = (
	amount: number,
	showSign = true,
	currency: CurrencyCode = "USD",
): string => {
	const formatted = formatCurrency(Math.abs(amount), { currency });
	if (!showSign) {
		return formatted;
	}

	return amount >= 0 ? `+${formatted}` : `-${formatted}`;
};

/**
 * Format percentage change with proper +/- indicators
 */
export const formatPercentageChange = (
	value: number,
	showSign = true,
): string => {
	const formatted = formatPercentage(Math.abs(value));
	if (!showSign) {
		return formatted;
	}

	return value >= 0 ? `+${formatted}` : `-${formatted}`;
};

/**
 * Get currency display for dashboard cards
 */
export const getDashboardCurrency = (
	amount: number,
	currency: CurrencyCode = "USD",
): {
	value: string;
	compact: string;
	raw: number;
} => {
	return {
		value: formatCurrency(amount, { currency }),
		compact: formatCompactCurrency(amount, currency),
		raw: amount,
	};
};

/**
 * Get percentage display with color coding
 */
export const getDashboardPercentage = (
	value: number,
): {
	value: string;
	color: string;
	trend: "positive" | "negative" | "neutral";
} => {
	let trend: "positive" | "negative" | "neutral";
	if (value > 0) {
		trend = "positive";
	} else if (value < 0) {
		trend = "negative";
	} else {
		trend = "neutral";
	}

	let color: string;
	if (trend === "positive") {
		color = "text-success-text";
	} else if (trend === "negative") {
		color = "text-destructive-text";
	} else {
		color = "text-muted-foreground";
	}

	return {
		value: formatPercentage(value),
		color,
		trend,
	};
};

/**
 * Collection rate status helper
 */
export const getCollectionRateStatus = (
	rate: number,
): {
	status: string;
	color: string;
	icon: string;
} => {
	if (rate >= 95) {
		return { status: "Excellent", color: "text-success", icon: "TARGET:" };
	} else if (rate >= 85) {
		return { status: "Good", color: "text-info", icon: "[OK]" };
	} else if (rate >= 70) {
		return { status: "Fair", color: "text-warning", icon: "WARNING:" };
	} else {
		return { status: "Poor", color: "text-destructive", icon: "[DOWN]" };
	}
};
