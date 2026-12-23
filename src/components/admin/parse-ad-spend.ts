import Papa from "papaparse";
import type { AdSpendRow } from "#hooks/api/query-keys/admin-campaign-keys";
import { formatCount } from "#lib/formatters/count";

/** The columns the import reads, as Meta Ads Manager names them. */
const COLUMNS = {
	from: "Reporting starts",
	to: "Reporting ends",
	campaign: "Campaign name",
	adSet: "Ad set name",
	ad: "Ad name",
	amount: "Amount spent (USD)",
} as const;

const MAX_ROWS = 5000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^\d+(?:\.\d+)?$/;

interface ParsedAdSpend {
	/** The first and last day in the file, `YYYY-MM-DD`. */
	from: string;
	to: string;
	rows: AdSpendRow[];
	/** Each campaign with what it spent, most first. */
	campaigns: Array<{ name: string; amount: number }>;
}

/**
 * Meta Ads Manager's CSV export, broken down by day. A file that cannot be
 * read exactly is refused with what to change, never partly imported.
 */
export function parseAdSpend(
	text: string,
): { ok: true; spend: ParsedAdSpend } | { ok: false; message: string } {
	const refuse = (message: string) => ({ ok: false, message }) as const;
	const { data, errors, meta } = Papa.parse<Record<string, string>>(
		text.replace(/^\uFEFF/, ""),
		{ header: true, skipEmptyLines: true, delimiter: "," },
	);
	const headers = meta.fields ?? [];

	const currency = headers.find((h) => /^Amount spent \((?!USD\))/.test(h));
	if (currency)
		return refuse(`Spend must be in US dollars, not "${currency}".`);
	const missing = Object.values(COLUMNS).filter((c) => !headers.includes(c));
	if (missing.length > 0) {
		return refuse(
			`The file is missing: ${missing.join(", ")}. Add ${missing.length === 1 ? "it" : "them"} in Ads Manager under Columns, then export again.`,
		);
	}
	if (errors.length > 0) {
		return refuse("The file is damaged or incomplete. Export it again.");
	}

	const rows: AdSpendRow[] = [];
	for (const [index, raw] of data.entries()) {
		const cell = (column: string) => (raw[column] ?? "").trim();
		const line = index + 2;
		const names = [
			cell(COLUMNS.campaign),
			cell(COLUMNS.adSet),
			cell(COLUMNS.ad),
		];
		// "Include summary totals" adds a row with no names.
		if (names.every((name) => name === "")) continue;
		const [campaign = "", adSet = "", ad = ""] = names;
		if (campaign === "" || adSet === "" || ad === "") {
			return refuse(
				`Row ${line} has no campaign, ad set or ad name. Export from the Ads tab.`,
			);
		}
		const day = cell(COLUMNS.from);
		if (!YMD.test(day) || !YMD.test(cell(COLUMNS.to))) {
			return refuse(`Row ${line} has a date the import can't read.`);
		}
		if (day !== cell(COLUMNS.to)) {
			return refuse(
				"The file adds several days together. In Ads Manager, set Breakdown to Day, then export again.",
			);
		}
		const amount = cell(COLUMNS.amount) || "0";
		if (!AMOUNT.test(amount)) {
			return refuse(`Row ${line} has an amount the import can't read.`);
		}
		rows.push({ day, campaign, adSet, ad, amount: Number(amount) });
	}

	if (rows.length === 0) return refuse("The file has no ads in it.");
	if (rows.length > MAX_ROWS) {
		return refuse(
			`The file has more than ${formatCount(MAX_ROWS, "row")}. Export a shorter period.`,
		);
	}

	const days = rows.map((row) => row.day).sort();
	const spent = new Map<string, number>();
	for (const row of rows) {
		spent.set(row.campaign, (spent.get(row.campaign) ?? 0) + row.amount);
	}
	return {
		ok: true,
		spend: {
			from: days[0] ?? "",
			to: days.at(-1) ?? "",
			rows,
			campaigns: [...spent]
				.map(([name, amount]) => ({ name, amount }))
				.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)),
		},
	};
}
