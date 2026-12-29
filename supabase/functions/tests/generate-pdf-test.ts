// In-process tests for generate-pdf Mode 1: a fake SupabaseClient and a
// stubbed StirlingPDF fetch; no network, no `functions serve`, no deploy
// (mirrors lease-signature-metering-test.ts).
//
// What it pins: a reportType the function does not build (the deleted
// maintenance and revenue row dumps, the removed 1099-NEC report,
// income-statement, cash-flow) is a 400 before the gate and any RPC, and so
// is a `{ leaseId }` body (the deleted lease-preview mode no caller sent);
// each page-backed report type is gated like
// export-report's (the 402 with upgrade_url, no RPC), its RPC errors are a
// 500, and a paid owner's PDF is printed from the same document
// export-report's pdf format posts here (`sectionedReportHtml` over the
// leaf's table, money in dollars as the pages print it, a month's scheduled
// rent and a lease's rent received under heads of their own): the
// /analytics/financial export, and the year-end and tax-documents pages for
// the year asked for (`_shared/tax-year-reports.ts`, whose rows the
// Vitest `__tests__/tax-year-reports.test.ts` proves equal to the pages').
// A valid body `today` (the owner's day, within one day of the UTC day) dates
// the document and is the p_today of every owner-day RPC; a malformed one
// falls back to the UTC day, never a 400.
//
// Run: deno test --allow-all --no-check \
//   --import-map=supabase/functions/deno.json \
//   supabase/functions/tests/generate-pdf-test.ts

import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "pdf-lib";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";
import { expenseCategoryLabel } from "../_shared/expense-categories.ts";
import { buildFinancialAnalyticsTable } from "../_shared/financial-analytics-report.ts";
import { inlineStyles } from "../_shared/inline-styles.ts";
import { sectionedReportHtml } from "../_shared/report-html.ts";
import type { RpcCall } from "../_shared/financial-analytics-report.ts";
import {
	buildTaxYearReport,
	propertyPerformancePageArgs,
	propertyReportName,
	TAX_DOCUMENTS_REPORT_TYPE,
	taxYearReportCalls,
	YEAR_END_REPORT_TYPE,
} from "../_shared/tax-year-reports.ts";

/**
 * The calls a tax-year report makes, as the loader sends them: its
 * get_property_performance_analytics call in one keyset page
 * (`propertyPerformancePageArgs`, every fixture fits one).
 */
function pagedCalls(calls: readonly RpcCall[]): RpcCall[] {
	return calls.map((call) =>
		call.name === "get_property_performance_analytics"
			? { ...call, args: propertyPerformancePageArgs(call.args, null) }
			: call,
	);
}

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://supabase.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("STIRLING_PDF_URL", "http://stirling.test/");
Deno.env.set("STIRLING_PDF_API_KEY", "stirling-test-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.tenantflow.app");

const { handleRequest } = await import("../generate-pdf/index.ts");

const NOW = new Date("2026-11-01T18:30:00Z");

const ANSWERS: Record<string, { data: unknown; error: unknown }> = {
	get_financial_overview: {
		data: {
			overview: { total_revenue: 1200, total_expenses: 200 },
			// 20261110123124: each lease's rent received less its expenses.
			lease_profitability: {
				window: "2026-01-01/2026-11-01",
				leases: [
					{
						lease_id: "l1",
						property_name: "Maple Court",
						property_deleted: false,
						unit_number: "M1",
						tenant_name: null,
						rent_received: 300,
						expenses: 50,
						net: 250,
					},
				],
			},
		},
		error: null,
	},
	get_revenue_trends_optimized: {
		data: [{ month: "2026-10", revenue: 100, collections: 50 }],
		error: null,
	},
	get_expense_summary: {
		data: {
			// A category slug (66.4 D-27), printed as its label.
			categories: [{ category: "repairs", amount: 200 }],
			monthly_totals: [{ month: "2026-10", amount: 200 }],
		},
		error: null,
	},
	get_billing_insights: { data: { tenantCount: 1 }, error: null },
};

/**
 * get_property_performance_analytics' answer to its keyset arguments
 * (20261208125834), which the year-end reports page the property rows with
 * (`readAllPagesOrEnd`): with p_keyset, the rows after p_after_property_id
 * (all when it is absent), by property_id, at most p_limit. Any other call
 * gets its answer as it is.
 */
function keysetAnswer(
	answer: { data: unknown; error: unknown },
	args: unknown,
): { data: unknown; error: unknown } {
	const arg = (key: string) =>
		args && typeof args === "object" ? Reflect.get(args, key) : undefined;
	if (arg("p_keyset") !== true) return answer;
	if (answer.error || !Array.isArray(answer.data)) return answer;
	const id = (row: unknown) =>
		typeof row === "object" && row !== null
			? String(Reflect.get(row, "property_id") ?? "")
			: "";
	const after = arg("p_after_property_id");
	const limit = arg("p_limit");
	const rows = answer.data
		.filter((row) => typeof after !== "string" || id(row) > after)
		.sort((a, b) => (id(a) === id(b) ? 0 : id(a) < id(b) ? -1 : 1))
		.slice(0, typeof limit === "number" ? limit : Infinity);
	return { ...answer, data: rows };
}

/** The owner kept 250.50 of a deposit in the year. */
const KEPT_DEPOSITS = [{ id: "k1", amount: -250.5 }];

function makeClient(
	plan: string,
	rpc: Record<string, { data: unknown; error: unknown }>,
): {
	client: SupabaseClient;
	rpcs: string[];
	calls: Array<{ name: string; args: unknown }>;
} {
	const rpcs: string[] = [];
	const calls: Array<{ name: string; args: unknown }> = [];
	const builder = (table: string) => {
		const filters: Array<[string, unknown]> = [];
		const b: Record<string, unknown> = {
			select: () => b,
			eq: (column: string, value: unknown) => {
				filters.push([column, value]);
				return b;
			},
			gt: () => b,
			filter: (column: string, operator: string, value: unknown) => {
				filters.push([`${column}.${operator}`, value]);
				return b;
			},
			order: () => b,
			// The year-end report's read of the owner's deleted property ids:
			// none deleted, and recorded like an RPC with its filters.
			limit: async () => {
				if (table === "deposit_entries") {
					calls.push({ name: table, args: filters });
					return { data: KEPT_DEPOSITS, error: null };
				}
				if (table !== "properties") return { data: null, error: null };
				calls.push({ name: "properties", args: filters });
				return { data: [], error: null };
			},
			single: async () =>
				table === "users"
					? {
							data: { subscription_status: "active", subscription_plan: plan },
							error: null,
						}
					: { data: null, error: null },
			insert: () => b,
			then: (resolve: (v: { data: null; error: null }) => void) =>
				resolve({ data: null, error: null }),
		};
		return b;
	};
	const client = fakeSupabaseClient({
		auth: {
			getUser: async () => ({ data: { user: { id: "owner-1" } }, error: null }),
		},
		from: (table: string) => builder(table),
		rpc: (name: string, args?: unknown) => {
			rpcs.push(name);
			calls.push({ name, args });
			// An answer keyed by the as-of date first (the tax-year reports read
			// the ledger as of two), then by name. The year-end reports read the
			// property rows in keyset pages through the RPC's own arguments (no
			// PostgREST filter: this builder has none), and a fixture of fewer
			// than a page is read in one.
			const asOf =
				args && typeof args === "object" && "end_date_param" in args
					? String(args.end_date_param)
					: "";
			return Promise.resolve(
				keysetAnswer(
					rpc[`${name}@${asOf}`] ??
						rpc[name] ?? { data: null, error: { message: `no ${name}` } },
					args,
				),
			);
		},
	});
	return { client, rpcs, calls };
}

function modeOne(): Request {
	return new Request("https://supabase.test/functions/v1/generate-pdf", {
		method: "POST",
		headers: {
			Authorization: "Bearer user-jwt",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			reportType: "financial-analytics",
			year: 2026,
			filename: "financial-analytics-2026-11-01.pdf",
		}),
	});
}

/** The service's page: A4, which generate-pdf turns into US Letter. */
async function a4Pdf(): Promise<Uint8Array<ArrayBuffer>> {
	const document = await PDFDocument.create();
	document.addPage([595.276, 841.89]);
	return new Uint8Array(await document.save());
}

/** The posted page without the styles generate-pdf writes on its elements. */
const unstyled = (html: string) => html.replace(/ style="[^"]*"/g, "");

async function withStirling(
	fn: (htmlPosts: string[]) => Promise<void>,
): Promise<void> {
	const prev = globalThis.fetch;
	const htmlPosts: string[] = [];
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		// Stirling-PDF 3.x's HTML conversion: the route, the API key header and
		// the page as an .html file in `fileInput` (its OpenAPI spec).
		assertEquals(String(input), "http://stirling.test/api/v1/convert/html/pdf");
		assertEquals(
			new Headers(init?.headers).get("X-API-KEY"),
			"stirling-test-key",
		);
		const form = init?.body;
		if (form instanceof FormData) {
			const file = form.get("fileInput");
			if (!(file instanceof File)) throw new Error("fileInput is not a file");
			assertEquals(file.name, "report.html");
			htmlPosts.push(await file.text());
		}
		return new Response(await a4Pdf(), { status: 200 });
	}) as typeof fetch;
	try {
		await fn(htmlPosts);
	} finally {
		globalThis.fetch = prev;
	}
}

Deno.test("Mode 1 financial-analytics prints export-report's document", async () => {
	await withStirling(async (htmlPosts) => {
		const { client, rpcs } = makeClient("growth", ANSWERS);
		const res = await handleRequest(modeOne(), {
			createClient: () => client,
			now: () => NOW,
		});
		assertEquals(res.status, 200);
		assertEquals(res.headers.get("Content-Type"), "application/pdf");
		const [page] = (await PDFDocument.load(await res.arrayBuffer())).getPages();
		const box = page?.getMediaBox();
		assertEquals([box?.width, box?.height], [612, 792]);
		assertEquals(Math.round(box?.y ?? 0), 25);
		assertEquals(rpcs.sort(), [
			"get_billing_insights",
			"get_expense_summary",
			"get_financial_overview",
			"get_revenue_trends_optimized",
		]);
		const table = buildFinancialAnalyticsTable({
			overview: ANSWERS.get_financial_overview?.data,
			revenueTrends: ANSWERS.get_revenue_trends_optimized?.data,
			expenseSummary: ANSWERS.get_expense_summary?.data,
			billingInsights: ANSWERS.get_billing_insights?.data,
		}, propertyReportName, expenseCategoryLabel);
		const html = unstyled(htmlPosts[0] ?? "");
		assert(
			html.includes(
				'<h2>Expenses by Category</h2><table class="table"><thead><tr><th class="th">Item</th><th class="th num">Value</th></tr></thead><tbody><tr><td class="td">Repairs</td><td class="td num">$200.00</td></tr></tbody>',
			),
			"the category's label and amount",
		);
		assert(!html.includes("repairs"), "no category slug");
		assert(html.includes('<td class="td num">$1,200.00</td>'), "Scheduled");
		assert(html.includes('<td class="td num">$200.00</td>'), "an expense");
		assert(!html.includes(">1200<"), "no bare amount");
		// Scheduled rent and rent received never share a column: the month
		// prints under the scheduled heads, the lease under Rent Received.
		assert(
			html.includes(
				'<h2>Scheduled Rent &amp; Expenses</h2><table class="table"><thead><tr><th class="th">Item</th><th class="th num">Scheduled Rent</th><th class="th num">Expenses</th><th class="th num">Scheduled Net</th></tr></thead><tbody><tr><td class="td">2026-10</td><td class="td num">$100.00</td><td class="td num">$200.00</td><td class="td num">-$100.00</td></tr></tbody>',
			),
			"the month's scheduled columns",
		);
		assert(
			html.includes(
				'<th class="th num">Rent Received</th><th class="th num">Expenses</th><th class="th num">Net</th></tr></thead><tbody><tr><td class="td">Period</td><td class="td">2026-01-01 to 2026-11-01</td><td class="td"></td><td class="td"></td><td class="td"></td></tr><tr><td class="td">Maple Court · M1</td><td class="td"></td><td class="td num">$300.00</td><td class="td num">$50.00</td><td class="td num">$250.00</td></tr></tbody>',
			),
			"the lease's rent received columns",
		);
		assertEquals(htmlPosts, [
			inlineStyles(sectionedReportHtml("Financial Analytics", "2026-11-01", table)),
		]);
	});
});

Deno.test("Mode 1 financial-analytics is gated: 402 with upgrade_url, no RPC", async () => {
	await withStirling(async (htmlPosts) => {
		const { client, rpcs } = makeClient("free", ANSWERS);
		const res = await handleRequest(modeOne(), { createClient: () => client });
		assertEquals(res.status, 402);
		const body = (await res.json()) as { upgrade_url?: string };
		assertEquals(body.upgrade_url, "/billing/plans?source=reports_gate");
		assertEquals(rpcs, []);
		assertEquals(htmlPosts, []);
	});
});

Deno.test("Mode 1 financial-analytics RPC error is a 500 and no PDF", async () => {
	for (const failing of Object.keys(ANSWERS)) {
		await withStirling(async (htmlPosts) => {
			const answers = {
				...ANSWERS,
				[failing]: { data: null, error: { message: "x" } },
			};
			const { client } = makeClient("growth", answers);
			const res = await handleRequest(modeOne(), {
				createClient: () => client,
			});
			assertEquals(res.status, 500, failing);
			assertEquals(await res.json(), { error: "An error occurred" });
			assertEquals(htmlPosts, []);
		});
	}
});

// The year-end and tax-documents pages' RPCs (`_shared/tax-year-reports.ts`),
// plus get_financial_overview, which these reports used to print flattened
// (answered here so that defect would show as a wrong document, not a 500).
const TAX_YEAR_ANSWERS: Record<string, { data: unknown; error: unknown }> = {
	get_financial_overview: ANSWERS.get_financial_overview ?? {
		data: null,
		error: null,
	},
	// The rent ledger as of December 31, 2024 and 2023 (get_billing_insights
	// with end_date_param, 20261110123114): 61,200 received in 2024.
	"get_billing_insights@2024-12-31": {
		data: { collectedTotal: 73400, unpaidTotal: 0, chargedTotal: 73400 },
		error: null,
	},
	"get_billing_insights@2023-12-31": {
		data: { collectedTotal: 12200, unpaidTotal: 0, chargedTotal: 12200 },
		error: null,
	},
	get_expense_summary: {
		data: {
			categories: [
				// Category slugs (66.4 D-27), printed as their labels.
				{ category: "repairs", amount: 2000, percentage: 18.0 },
				{ category: "mortgage_interest", amount: 9000.5, percentage: 82.0 },
			],
			total_amount: 11000.5,
		},
		error: null,
	},
	get_property_performance_analytics: {
		data: [
			{
				property_id: "p1",
				// An owner-entered name with markup, escaped in the document.
				property_name: "<b>Maple</b> Court",
				total_revenue: 61200,
				total_expenses: 11000.5,
				net_income: 50199.5,
				timeframe: "2024-01-01/2024-12-31",
			},
		],
		error: null,
	},
};

function modeOneFor(
	reportType: string,
	year: unknown,
	today?: unknown,
): Request {
	return new Request("https://supabase.test/functions/v1/generate-pdf", {
		method: "POST",
		headers: {
			Authorization: "Bearer user-jwt",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ reportType, year, filename: "report.pdf", today }),
	});
}

const TAX_YEAR_TYPES = [YEAR_END_REPORT_TYPE, TAX_DOCUMENTS_REPORT_TYPE];

Deno.test("Mode 1 year-end and tax documents print their page for the year asked for", async () => {
	for (const reportType of TAX_YEAR_TYPES) {
		await withStirling(async (htmlPosts) => {
			const { client, calls } = makeClient("growth", TAX_YEAR_ANSWERS);
			const res = await handleRequest(modeOneFor(reportType, 2024), {
				createClient: () => client,
				now: () => NOW,
			});
			assertEquals(res.status, 200, reportType);
			assertEquals(calls, [
				...pagedCalls(
					taxYearReportCalls(reportType, "owner-1", 2024, "2026-11-01"),
				),
				// Both read the deposit entries the owner kept in the year.
				{
					name: "deposit_entries",
					args: [
						["owner_user_id.eq", "owner-1"],
						["kind.eq", "deduction"],
						["reason.neq", "unpaid_rent"],
						["leases.lease_status.neq", "inactive"],
						["entry_date.gte", "2024-01-01"],
						["entry_date.lte", "2024-12-31"],
					],
				},
				// The year-end report also reads the owner's deleted property ids,
				// scoped by the validated owner id (the admin client bypasses RLS).
				...(reportType === YEAR_END_REPORT_TYPE
					? [
							{
								name: "properties",
								args: [
									["owner_user_id", "owner-1"],
									["status", "inactive"],
								],
							},
						]
					: []),
			]);
			const report = buildTaxYearReport(
				reportType,
				{
					ledgerAtYearEnd:
						TAX_YEAR_ANSWERS["get_billing_insights@2024-12-31"]?.data ?? null,
					ledgerAtPriorYearEnd:
						TAX_YEAR_ANSWERS["get_billing_insights@2023-12-31"]?.data ?? null,
					expenseSummary: TAX_YEAR_ANSWERS.get_expense_summary?.data ?? null,
					propertyPerformance:
						TAX_YEAR_ANSWERS.get_property_performance_analytics?.data ?? null,
					deletedProperties: [],
					keptDeposits: KEPT_DEPOSITS,
				},
				2024,
				expenseCategoryLabel,
				"2026-11-01",
			);
			const html = unstyled(htmlPosts[0] ?? "");
			assert(html.includes("<h2>Expenses by Category</h2>"), reportType);
			assert(html.includes('<td class="td">Mortgage interest</td>'), reportType);
			assert(html.includes('<td class="td">Repairs</td>'), reportType);
			assert(!html.includes("mortgage_interest"), `${reportType}: no slug`);
			assert(
				html.includes('<td class="td num">$61,200.00</td>'),
				`${reportType}: rent received in dollars`,
			);
			assert(
				html.includes('<td class="td">Deposit Money Kept</td>') &&
					html.includes('<td class="td num">$250.50</td>'),
				`${reportType}: the deposit money kept`,
			);
			assert(!/1099|threshold/i.test(html), `${reportType}: no 1099 section`);
			assert(!html.includes(">61200<"), `${reportType}: no bare amount`);
			assert(!html.includes(">9000.5<"), `${reportType}: no bare amount`);
			assertEquals(htmlPosts, [
				inlineStyles(sectionedReportHtml(report.title, "2026-11-01", report.table)),
			]);
			assert(html.includes("2024"), reportType);
			assert(!html.includes("<b>Maple</b>"), reportType);
			if (reportType === YEAR_END_REPORT_TYPE) {
				assert(
					html.includes('<td class="td">&lt;b&gt;Maple&lt;/b&gt; Court</td>'),
					"the property's name, escaped",
				);
			}
			assert(!html.includes("overview"), reportType);
		});
	}
});

Deno.test("Mode 1 tax-year reports are gated: 402 with upgrade_url, no RPC", async () => {
	for (const reportType of TAX_YEAR_TYPES) {
		await withStirling(async (htmlPosts) => {
			const { client, rpcs } = makeClient("free", TAX_YEAR_ANSWERS);
			const res = await handleRequest(modeOneFor(reportType, 2024), {
				createClient: () => client,
			});
			assertEquals(res.status, 402, reportType);
			const body = (await res.json()) as { upgrade_url?: string };
			assertEquals(body.upgrade_url, "/billing/plans?source=reports_gate");
			assertEquals(rpcs, []);
			assertEquals(htmlPosts, []);
		});
	}
});

Deno.test("Mode 1 tax-year RPC errors are a 500 and no PDF", async () => {
	for (const reportType of TAX_YEAR_TYPES) {
		for (const { name, args } of taxYearReportCalls(
			reportType,
			"owner-1",
			2024,
			"2026-11-01",
		)) {
			// The answer the call reads: by as-of date first, as makeClient looks.
			const key =
				"end_date_param" in args ? `${name}@${String(args.end_date_param)}` : name;
			await withStirling(async (htmlPosts) => {
				const answers = {
					...TAX_YEAR_ANSWERS,
					[key]: { data: null, error: { message: "x" } },
				};
				const { client } = makeClient("growth", answers);
				const res = await handleRequest(modeOneFor(reportType, 2024), {
					createClient: () => client,
				});
				assertEquals(res.status, 500, `${reportType} ${key}`);
				assertEquals(await res.json(), { error: "An error occurred" });
				assertEquals(htmlPosts, []);
			});
		}
	}
});

/** The four financial-analytics calls, with `day` as the owner's day. */
function financialAnalyticsCalls(day: string) {
	return [
		{ name: "get_billing_insights", args: { owner_id_param: "owner-1" } },
		{ name: "get_expense_summary", args: { p_user_id: "owner-1", p_today: day } },
		{
			name: "get_financial_overview",
			args: { p_user_id: "owner-1", p_today: day },
		},
		{
			name: "get_revenue_trends_optimized",
			args: { p_user_id: "owner-1", p_months: 12, p_today: day },
		},
	];
}

const byName = (a: { name: string }, b: { name: string }) =>
	a.name.localeCompare(b.name);

Deno.test("Mode 1 financial-analytics reads the owner's day from the body", async () => {
	// NOW is 2026-11-01 in UTC; 2026-10-31 is a day behind it, inside the
	// one-day bound, so it is honoured as the owner's day.
	for (const [today, day] of [
		["2026-10-31", "2026-10-31"],
		["2026-13-45", "2026-11-01"],
		["not a day", "2026-11-01"],
		[undefined, "2026-11-01"],
	] as const) {
		await withStirling(async (htmlPosts) => {
			const { client, calls } = makeClient("growth", ANSWERS);
			const res = await handleRequest(
				modeOneFor("financial-analytics", 2026, today),
				{ createClient: () => client, now: () => NOW },
			);
			assertEquals(res.status, 200, String(today));
			assertEquals([...calls].sort(byName), financialAnalyticsCalls(day));
			const table = buildFinancialAnalyticsTable({
				overview: ANSWERS.get_financial_overview?.data,
				revenueTrends: ANSWERS.get_revenue_trends_optimized?.data,
				expenseSummary: ANSWERS.get_expense_summary?.data,
				billingInsights: ANSWERS.get_billing_insights?.data,
			}, propertyReportName, expenseCategoryLabel);
			assertEquals(htmlPosts, [
				inlineStyles(sectionedReportHtml("Financial Analytics", day, table)),
			]);
		});
	}
});

Deno.test("Mode 1 tax-year reports send the body's day as p_today", async () => {
	for (const reportType of TAX_YEAR_TYPES) {
		await withStirling(async () => {
			const { client, calls } = makeClient("growth", TAX_YEAR_ANSWERS);
			const res = await handleRequest(
				modeOneFor(reportType, 2024, "2026-10-31"),
				{ createClient: () => client, now: () => NOW },
			);
			assertEquals(res.status, 200, reportType);
			assertEquals(
				calls.filter(
					(c) => c.name !== "properties" && c.name !== "deposit_entries",
				),
				pagedCalls(
					taxYearReportCalls(reportType, "owner-1", 2024, "2026-10-31"),
				),
				reportType,
			);
		});
	}
});

Deno.test("Mode 1 rejects a year that is not a four-digit integer", async () => {
	for (const year of [2026.5, "2026", 99999, 26, null]) {
		await withStirling(async (htmlPosts) => {
			const { client, rpcs } = makeClient("growth", TAX_YEAR_ANSWERS);
			const res = await handleRequest(modeOneFor(YEAR_END_REPORT_TYPE, year), {
				createClient: () => client,
			});
			assertEquals(res.status, 400, String(year));
			assertEquals(rpcs, []);
			assertEquals(htmlPosts, []);
		});
	}
});

Deno.test("Mode 1 rejects a reportType it does not build, before the gate and any RPC", async () => {
	for (const reportType of [
		"maintenance",
		// The year-end page's 1099-NEC section, removed in 66.2-39.
		"1099",
		"revenue",
		"income-statement",
		"cash-flow",
		"Year-End",
	]) {
		for (const plan of ["growth", "free"]) {
			await withStirling(async (htmlPosts) => {
				const { client, rpcs } = makeClient(plan, TAX_YEAR_ANSWERS);
				const res = await handleRequest(modeOneFor(reportType, 2026), {
					createClient: () => client,
				});
				assertEquals(res.status, 400, `${reportType} ${plan}`);
				assertEquals(await res.json(), {
					error:
						"reportType must be one of: financial-analytics, year-end, financial",
				});
				assertEquals(rpcs, []);
				assertEquals(htmlPosts, []);
			});
		}
	}
});

Deno.test("a { leaseId } body (the deleted lease-preview mode) is a 400, with no read", async () => {
	await withStirling(async (htmlPosts) => {
		const { client, rpcs } = makeClient("growth", TAX_YEAR_ANSWERS);
		let tableReads = 0;
		const counting = new Proxy(client, {
			get(target, prop, receiver) {
				if (prop === "from") {
					return (table: string) => {
						tableReads++;
						return target.from(table);
					};
				}
				return Reflect.get(target, prop, receiver);
			},
		});
		const res = await handleRequest(
			new Request("https://supabase.test/functions/v1/generate-pdf", {
				method: "POST",
				headers: {
					Authorization: "Bearer user-jwt",
					"Content-Type": "application/json",
				},
				body: JSON.stringify({ leaseId: "lease-1", filename: "lease.pdf" }),
			}),
			{ createClient: () => counting },
		);
		assertEquals(res.status, 400);
		assertEquals(rpcs, []);
		assertEquals(tableReads, 0);
		assertEquals(htmlPosts, []);
	});
});
