/**
 * Every call of an owner-day RPC passes the owner's local day (DATE-01, V-2).
 *
 * Phase 66.3.1 gives each owner RPC whose figures depend on "today" a
 * `p_today date default current_date` argument, so the owner's browser decides
 * the day instead of the database's UTC clock. A call that omits it still
 * succeeds and silently reads the UTC day: after 18:00 CST the owner sees
 * tomorrow's month, quarter or year (the Phase 66.3 Reports -> Expenses
 * failure). The generated types make `p_today` optional, so typecheck cannot
 * force it; this scan does.
 *
 * Covered, over every non-test `.ts`/`.tsx` under `src/` and
 * `supabase/functions/`, the four ways the tree calls an RPC:
 *   - `.rpc("name", { ... })`, on one line or across lines;
 *   - the Edge `_shared` records `{ name: "name", args: { ... } }`;
 *   - `.rpc("name", identifier)`, variable args, allowed only through
 *     VARIABLE_ARGS_CALLS, whose file must declare `p_today: string;`;
 *   - `.rpc("name")` with no args, always a finding.
 * The RPC is matched by name, never by `p_user_id`
 * (get_maintenance_analytics takes `user_id`).
 *
 * Pure filesystem read: no production code is imported.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const CODE_ROOTS = ["src", "supabase/functions"] as const;

/** The owner RPCs whose result depends on the owner's day (66.3.1 A1). */
const OWNER_DAY_RPCS = [
	"get_dashboard_data_v2",
	"get_dashboard_stats",
	"get_expense_summary",
	"get_financial_overview",
	"get_revenue_trends_optimized",
	"get_occupancy_trends_optimized",
	"get_maintenance_analytics",
	"get_property_performance_analytics",
	"get_collection_rate",
	"get_lease_ledger_summary",
	"reverse_charge",
	"reverse_receipt",
	"calculate_monthly_metrics",
	"get_dashboard_time_series",
	"get_lease_stats",
] as const;

/** The three owner-day RPCs no production code calls. */
const UNCALLED_RPCS = new Set<string>([
	"calculate_monthly_metrics",
	"get_dashboard_time_series",
	"get_lease_stats",
]);

/**
 * Calls whose args object is a variable. The scan cannot read the object, so
 * the file must declare the args type with a required `p_today: string;`.
 */
const VARIABLE_ARGS_CALLS: readonly {
	readonly file: string;
	readonly rpc: string;
	readonly typePattern: RegExp;
}[] = [
	{
		file: "src/hooks/api/query-keys/property-performance-mappers.ts",
		rpc: "get_property_performance_analytics",
		typePattern: /p_today: string;/,
	},
];

/**
 * Call sites not yet converted, as `"<relPath>::<rpc>"`.
 *
 * The generated types make `p_today` optional (`p_today?: string`), so only
 * this scan forces a caller to pass it. This set is transitional: the wiring
 * plans 66.3.1-03..09 convert its call sites and remove their entries, and
 * plan 66.3.1-11 deletes the set, so the guard is absolute when the phase
 * ends. Never add an entry: a new call passes `p_today`.
 */
const TRANSITIONAL_PENDING: ReadonlySet<string> = new Set([
	"src/hooks/api/use-analytics.ts::get_financial_overview",
	"src/hooks/api/use-analytics.ts::get_revenue_trends_optimized",
	"src/hooks/api/use-analytics.ts::get_expense_summary",
	"src/hooks/api/use-analytics.ts::get_maintenance_analytics",
	"src/hooks/api/use-owner-dashboard.ts::get_dashboard_data_v2",
	"src/hooks/api/use-owner-dashboard-financial.ts::get_revenue_trends_optimized",
	"src/hooks/api/use-owner-dashboard-financial.ts::get_expense_summary",
	"src/hooks/api/use-owner-dashboard-financial.ts::get_collection_rate",
	"src/hooks/api/query-keys/property-keys.ts::get_property_performance_analytics",
	"src/hooks/api/query-keys/rent-ledger-keys.ts::get_lease_ledger_summary",
	"src/hooks/api/query-keys/report-keys.ts::get_revenue_trends_optimized",
	"src/hooks/api/query-keys/expense-keys.ts::get_expense_summary",
	"src/hooks/api/query-keys/property-performance-mappers.ts::get_property_performance_analytics",
	"src/hooks/api/query-keys/rent-ledger-mutation-options.ts::reverse_charge",
	"src/hooks/api/query-keys/rent-ledger-mutation-options.ts::reverse_receipt",
	"src/hooks/api/query-keys/report-analytics-keys.ts::get_expense_summary",
	"src/hooks/api/query-keys/report-analytics-keys.ts::get_dashboard_stats",
	"src/hooks/api/query-keys/report-analytics-keys.ts::get_maintenance_analytics",
	"src/hooks/api/query-keys/financial-keys.ts::get_expense_summary",
	"supabase/functions/_shared/tax-year-reports.ts::get_expense_summary",
	"supabase/functions/_shared/tax-year-reports.ts::get_property_performance_analytics",
	"supabase/functions/_shared/financial-analytics-report.ts::get_financial_overview",
	"supabase/functions/_shared/financial-analytics-report.ts::get_revenue_trends_optimized",
	"supabase/functions/_shared/financial-analytics-report.ts::get_expense_summary",
]);

const FIX_HINT =
	"pass p_today: <the owner's local day> (useLocalToday / formatLocalYmd)";

type CallShape = "literal" | "edge-args" | "variable" | "no-args";

interface OwnerDayCall {
	readonly file: string;
	readonly line: number;
	readonly rpc: string;
	readonly shape: CallShape;
	/** The args object's text (literal, edge-args) or the identifier (variable). */
	readonly args: string;
}

function isExcluded(relPath: string): boolean {
	return (
		relPath.includes("/__tests__/") ||
		/\.(test|spec)\.[^/]+$/.test(relPath) ||
		relPath.startsWith("src/test/") ||
		relPath.startsWith("supabase/functions/tests/") ||
		relPath === "src/types/supabase.ts" ||
		relPath.endsWith(".d.ts")
	);
}

function collect(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === "node_modules") continue;
		const abs = join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...collect(abs));
		} else if (/\.(ts|tsx)$/.test(entry.name)) {
			const relPath = relative(ROOT, abs);
			if (!isExcluded(relPath)) out.push(relPath);
		}
	}
	return out;
}

function lineOf(source: string, index: number): number {
	return source.slice(0, index).split("\n").length;
}

/** The text between the `{` at `open` and its matching `}`, or null. */
function balancedObject(source: string, open: number): string | null {
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		const ch = source[i];
		if (ch === "{") depth++;
		else if (ch === "}") {
			depth--;
			if (depth === 0) return source.slice(open + 1, i);
		}
	}
	return null;
}

const OWNER_DAY_SET = new Set<string>(OWNER_DAY_RPCS);
const RPC_CALL = /\.rpc\(\s*"(\w+)"\s*([,)])/g;
const EDGE_RECORD = /\bname:\s*"(\w+)"/g;

/** One record per call of an owner-day RPC, in file then source order. */
function findOwnerDayCalls(files: ReadonlyMap<string, string>): OwnerDayCall[] {
	const calls: OwnerDayCall[] = [];
	for (const [file, source] of files) {
		const found: { at: number; call: OwnerDayCall }[] = [];
		for (const match of source.matchAll(RPC_CALL)) {
			const rpc = match[1] ?? "";
			if (!OWNER_DAY_SET.has(rpc)) continue;
			const nameAt = match.index + match[0].indexOf(`"${rpc}"`);
			const line = lineOf(source, nameAt);
			if (match[2] === ")") {
				found.push({
					at: nameAt,
					call: { file, line, rpc, shape: "no-args", args: "" },
				});
				continue;
			}
			const rest = source.slice(match.index + match[0].length);
			const lead = rest.length - rest.trimStart().length;
			const argsAt = match.index + match[0].length + lead;
			if (source[argsAt] === "{") {
				found.push({
					at: nameAt,
					call: {
						file,
						line,
						rpc,
						shape: "literal",
						args: balancedObject(source, argsAt) ?? "",
					},
				});
			} else {
				const identifier = /^[\w.]+/.exec(source.slice(argsAt))?.[0] ?? "";
				found.push({
					at: nameAt,
					call: { file, line, rpc, shape: "variable", args: identifier },
				});
			}
		}
		for (const match of source.matchAll(EDGE_RECORD)) {
			const rpc = match[1] ?? "";
			if (!OWNER_DAY_SET.has(rpc)) continue;
			const line = lineOf(source, match.index);
			const after = source.slice(match.index + match[0].length);
			const argsKey = /^\s*,\s*args:\s*\{/.exec(after);
			if (argsKey === null) {
				found.push({
					at: match.index,
					call: { file, line, rpc, shape: "no-args", args: "" },
				});
				continue;
			}
			const open = match.index + match[0].length + argsKey[0].length - 1;
			found.push({
				at: match.index,
				call: {
					file,
					line,
					rpc,
					shape: "edge-args",
					args: balancedObject(source, open) ?? "",
				},
			});
		}
		found.sort((a, b) => a.at - b.at);
		calls.push(...found.map((f) => f.call));
	}
	return calls;
}

/** `file:line rpc …` for every call that does not pass the owner's day. */
function ownerDayFindings(
	files: ReadonlyMap<string, string>,
	pending: ReadonlySet<string>,
): string[] {
	const findings: string[] = [];
	for (const call of findOwnerDayCalls(files)) {
		if (pending.has(`${call.file}::${call.rpc}`)) continue;
		const where = `${call.file}:${call.line} ${call.rpc}`;
		switch (call.shape) {
			case "literal":
			case "edge-args":
				if (!/\bp_today\b/.test(call.args)) {
					findings.push(`${where} omits p_today`);
				}
				break;
			case "variable": {
				const entry = VARIABLE_ARGS_CALLS.find(
					(e) => e.file === call.file && e.rpc === call.rpc,
				);
				const source = files.get(call.file) ?? "";
				if (entry === undefined || !entry.typePattern.test(source)) {
					findings.push(`${where} passes args not typed with p_today`);
				}
				break;
			}
			case "no-args":
				findings.push(`${where} omits p_today`);
				break;
		}
	}
	return findings;
}

describe("owner-day RPC calls pass p_today (V-2)", () => {
	const paths = CODE_ROOTS.flatMap((root) => collect(join(ROOT, root)));
	const files = new Map(
		paths.map((relPath) => [
			relPath,
			readFileSync(join(ROOT, relPath), "utf8"),
		]),
	);

	it("lists the 15 owner-day RPCs", () => {
		expect(OWNER_DAY_RPCS).toHaveLength(15);
		expect(new Set(OWNER_DAY_RPCS).size).toBe(15);
	});

	it("flags each shape that omits p_today, and passes the ones that send it", () => {
		const planted = new Map([
			[
				"a.ts",
				'await supabase.rpc("get_expense_summary", { p_user_id: id, p_today: today });',
			],
			["b.ts", 'await supabase.rpc("get_expense_summary", { p_user_id: id });'],
			[
				"c.ts",
				'const r = await supabase.rpc(\n\t"get_maintenance_analytics",\n\t{ user_id: id },\n);',
			],
			[
				"d.ts",
				'const { error } =\n\tkind === "charge"\n\t\t? await supabase.rpc("reverse_charge", { p_charge_id: id })\n\t\t: await supabase.rpc("reverse_receipt", { p_receipt_id: id });',
			],
			[
				"e.ts",
				'const calls = {\n\toverview: { name: "get_financial_overview", args: { p_user_id: userId } },\n};',
			],
			[
				"f.ts",
				'const calls = {\n\toverview: {\n\t\tname: "get_financial_overview",\n\t\targs: { p_user_id: userId, p_today: today },\n\t},\n};',
			],
			["g.ts", 'await supabase.rpc("get_lease_stats");'],
			[
				"h.ts",
				'await supabase.rpc("get_property_performance_analytics", args);',
			],
			[
				"src/hooks/api/query-keys/property-performance-mappers.ts",
				'function f(args: { p_user_id: string; p_today: string; }) {\n\treturn supabase.rpc("get_property_performance_analytics", args);\n}',
			],
			[
				"i.ts",
				'await supabase.rpc("get_billing_insights", { owner_id_param: id });',
			],
		]);
		expect(ownerDayFindings(planted, new Set())).toEqual([
			"b.ts:1 get_expense_summary omits p_today",
			"c.ts:2 get_maintenance_analytics omits p_today",
			"d.ts:3 reverse_charge omits p_today",
			"d.ts:4 reverse_receipt omits p_today",
			"e.ts:2 get_financial_overview omits p_today",
			"g.ts:1 get_lease_stats omits p_today",
			"h.ts:1 get_property_performance_analytics passes args not typed with p_today",
		]);
	});

	it("reports a listed variable-args call whose file types p_today as optional", () => {
		const planted = new Map([
			[
				"src/hooks/api/query-keys/property-performance-mappers.ts",
				'function f(args: { p_user_id: string; p_today?: string; }) {\n\treturn supabase.rpc("get_property_performance_analytics", args);\n}',
			],
		]);
		expect(ownerDayFindings(planted, new Set())).toEqual([
			"src/hooks/api/query-keys/property-performance-mappers.ts:2 get_property_performance_analytics passes args not typed with p_today",
		]);
	});

	it("records each call's shape and args", () => {
		const planted = new Map([
			[
				"x.ts",
				'supabase.rpc(\n\t"get_collection_rate",\n\t{ p_user_id: id, p_month: m },\n);\nsupabase.rpc("get_lease_stats");\nsupabase.rpc("get_property_performance_analytics", args);\nconst r = { name: "get_expense_summary", args: { p_user_id: id, p_start_date: `${y}-01-01` } };',
			],
		]);
		expect(findOwnerDayCalls(planted)).toEqual([
			{
				file: "x.ts",
				line: 2,
				rpc: "get_collection_rate",
				shape: "literal",
				args: " p_user_id: id, p_month: m ",
			},
			{
				file: "x.ts",
				line: 5,
				rpc: "get_lease_stats",
				shape: "no-args",
				args: "",
			},
			{
				file: "x.ts",
				line: 6,
				rpc: "get_property_performance_analytics",
				shape: "variable",
				args: "args",
			},
			{
				file: "x.ts",
				line: 7,
				rpc: "get_expense_summary",
				shape: "edge-args",
				args: " p_user_id: id, p_start_date: `${y}-01-01` ",
			},
		]);
	});

	it("exempts a pending pair, and a stale pending entry is not a finding", () => {
		const planted = new Map([
			["b.ts", 'await supabase.rpc("get_expense_summary", { p_user_id: id });'],
		]);
		expect(
			ownerDayFindings(
				planted,
				new Set(["b.ts::get_expense_summary", "gone.ts::get_lease_stats"]),
			),
		).toEqual([]);
	});

	it("walks both roots and recognizes the tree's calls", () => {
		// A walker or matcher that silently found nothing would pass vacuously.
		for (const root of CODE_ROOTS) {
			expect(
				paths.some((p) => p.startsWith(`${root}/`)),
				root,
			).toBe(true);
		}
		expect(paths).not.toContain("src/types/supabase.ts");
		expect(paths.some((p) => p.includes("/__tests__/"))).toBe(false);

		const calls = findOwnerDayCalls(files);
		expect(calls.length).toBeGreaterThanOrEqual(30);
		expect(calls.some((c) => c.file.startsWith("supabase/functions/"))).toBe(
			true,
		);
		const seen = new Set(calls.map((c) => c.rpc));
		for (const rpc of OWNER_DAY_RPCS) {
			if (UNCALLED_RPCS.has(rpc)) continue;
			expect(seen.has(rpc), rpc).toBe(true);
		}
	});

	it("every pending entry names a file that exists", () => {
		for (const entry of TRANSITIONAL_PENDING) {
			const [file, rpc] = entry.split("::");
			expect(existsSync(join(ROOT, file ?? "")), entry).toBe(true);
			expect(OWNER_DAY_SET.has(rpc ?? ""), entry).toBe(true);
		}
	});

	it("finds no call outside the transitional list that omits p_today", () => {
		const findings = ownerDayFindings(files, TRANSITIONAL_PENDING);
		expect(findings, `${FIX_HINT}:\n${findings.join("\n")}`).toEqual([]);
	});
});
