/**
 * @vitest-environment jsdom
 * What the app says about deleting, anonymizing, exporting and keeping an
 * owner's data, held to what the code does (66.2-39 fix round 4, Part 8i).
 *
 * Both Danger Zones said "After 30 days, all your data will be permanently
 * anonymized", the scheduled notice said "Your account will be permanently
 * deleted on <date>", and the plan-end panels said "Your data will be deleted
 * on <date>". The job keeps leases, tenants, expenses, the rent ledger, the
 * emergency contact and the sign-in, waits while a lease is active, and
 * nothing deletes data when a plan ends. Each sentence of the deletion copy
 * is read against the latest migration body of the function that does it, so
 * a migration that changes the job fails here until the copy follows.
 *
 * The legal pages said the same false things (66.2-39 fix round 4, Part 8j;
 * owner, 2026-11-09: rewrite them to match): data "deleted within 90 days",
 * payment records "retained for 7 years", "export your data at any time",
 * "delete your account and associated data at any time", "we comply with GDPR
 * requirements", backups "for up to 90 days". Their passages are held to the
 * same function bodies and the export function, and the false-claim scan now
 * reads them too.
 *
 * Owner, 2026-11-09 (Part 8k): an owner whose plan or trial has lapsed reaches
 * Settings, its export and its deletion request (the proxy exempts Settings
 * from its subscription gate). The privacy policy said both worked only "while
 * your subscription or trial is active", and the cancel dialog that a plan
 * must be chosen "to open the app again"; both now say what the proxy does.
 *
 * Part 8l: what a lapsed owner can reach was understated the other way. The
 * lapsed banner said "Premium features are disabled until your subscription
 * is renewed" and the billing tab "Upgrade to unlock premium features", while
 * the proxy closes every owner page but Settings and the plan pages; and the
 * plan pages promised "all features" on any plan, though e-sign and premium
 * reports are Growth and Max only. The scan holds those phrases out too.
 *
 * Part 8n: the emails the app sends are copy too, so the scan reads
 * `supabase/functions` as well. The failed-payment email said the
 * subscription "will be canceled and premium features will be disabled" once
 * the retries ran out (the paid features stop at once while past due, before
 * any cancellation), and the trial-ending email told every owner to add a
 * payment method "to keep uninterrupted access", "otherwise" the subscription
 * is canceled, though Stripe sends it to an owner who has one too.
 *
 * Part 8o: Stripe's Revenue recovery settings are known (owner, 2026-11-09):
 * a failed renewal is retried, and the subscription is canceled when every
 * retry fails. The terms said only that "continued payment failure" may
 * suspend the service, though the paid features pause at the first failure;
 * Part 8n's email said every page closes "until your subscription is active
 * again", though a canceled subscription stays canceled and the owner chooses
 * a plan.
 *
 * Part 8o (main session): the trial-ending email's subject said "ends in 3
 * days" to owners with less time left.
 *
 * Part 8o (main session): the no-subscription banner promised that a
 * subscription would "unlock all" features, though the plans differ.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_DELETION_COPY } from "#components/settings/deletion-scheduled-notice";
import { authKeys } from "#hooks/api/use-auth";
import { readOwnerExportTables } from "../../../../supabase/functions/_shared/owner-data-export";
import { readAllPages } from "../../../../supabase/functions/_shared/read-all-pages";

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: {
			getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
			getSession: vi.fn(),
		},
		rpc: vi.fn(),
		from: vi.fn(),
	}),
}));

vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

import { AccountDataSection } from "../account-data-section";
import { GdprDataActions } from "../gdpr-data-actions";

const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, "supabase/migrations");

/** The body of the newest `create or replace function public.<name>(` in the ledger. */
function latestFunctionBody(name: string): { file: string; body: string } {
	const head = new RegExp(
		`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`,
		"i",
	);
	const files = readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort();
	for (const file of files.reverse()) {
		const sql = readFileSync(join(MIGRATIONS, file), "utf8");
		const start = sql.search(head);
		if (start === -1) continue;
		const rest = sql.slice(start);
		const end = rest.search(/^\$[a-z_]*\$;/im);
		return { file, body: end === -1 ? rest : rest.slice(0, end) };
	}
	throw new Error(`no migration defines public.${name}`);
}

function renderWith(ui: ReactNode, deletionRequestedAt: string | null) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Infinity } },
	});
	queryClient.setQueryData(authKeys.deletionStatus(), {
		deletion_requested_at: deletionRequestedAt,
	});
	return render(
		createElement(QueryClientProvider, { client: queryClient }, ui),
	);
}

afterEach(() => {
	cleanup();
});

/** A write to a record the deletion copy says is kept for 7 years. */
const KEPT_RECORDS =
	/(delete from|update) public\.(leases|tenants|units|maintenance_requests|inspections|unit_turnovers|vendors|documents|expenses|deposit_entries|deposit_settlements|tenant_notices|rent_charges|rent_receipts)\b/;

describe("the account-deletion copy is what the job does", () => {
	const request = latestFunctionBody("request_account_deletion");
	const nightly = latestFunctionBody("process_account_deletions");
	const anonymize = latestFunctionBody("anonymize_deleted_user");

	it("reads the job from the ledger's newest bodies", () => {
		expect(request.file).toBe(
			"20260710220901_reconcile_request_account_deletion.sql",
		);
		expect(nightly.file).toMatch(/^\d{14}_full_account_deletion\.sql$/);
		// P0-5 deletes the departing owner's feedback (P0-4, before it, their
		// sign-up campaign record); matched by suffix because the file is
		// renamed to its production version on apply.
		expect(anonymize.file).toMatch(/^\d{14}_full_account_deletion\.sql$/);
	});

	it("the request only stamps the date, so it never refuses for a lease or a payment", () => {
		expect(request.body).toMatch(/set deletion_requested_at = now\(\)/);
		expect(request.body).not.toMatch(/lease|payment|rent/i);
		expect(ACCOUNT_DELETION_COPY.intro).toBe(
			"Request deletion of your account. It runs after 30 days, and you can cancel until then.",
		);
	});

	it("the nightly job runs once the request is 30 days old and retries a failure", () => {
		expect(nightly.body).toMatch(
			/deletion_requested_at < now\(\) - interval '30 days'/,
		);
		expect(nightly.body).toMatch(/perform public\.anonymize_deleted_user/);
		expect(nightly.body).toMatch(/exception when others/);
		expect(ACCOUNT_DELETION_COPY.confirmTitle).toBe(
			"This schedules your account for deletion in 30 days.",
		);
	});

	it("waits while a lease is active", () => {
		expect(anonymize.body).toMatch(
			/lease_status = 'active'[\s\S]*raise exception/,
		);
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(
			"If a lease is still active then, deletion waits until none is.",
		);
	});

	it("deletes the sign-in, profile, photo files and emergency contact", () => {
		expect(anonymize.body).toMatch(
			/delete from auth\.users where id = p_user_id;\s*end;/,
		);
		expect(anonymize.body).toMatch(
			/insert into public\.storage_object_deletions[\s\S]*bucket_id = 'avatars'/,
		);
		for (const set of [
			/emergency_contact_name = null/,
			/emergency_contact_phone = null/,
			/emergency_contact_relationship = null/,
			/full_name = '\[deleted user\]'/,
			/email = '\[deleted-'/,
			/phone = null/,
			/avatar_url = null/,
		]) {
			expect(anonymize.body).toMatch(set);
		}
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(
			"your sign-in, name, email, phone, photo and emergency contact are deleted",
		);
	});

	it("marks the properties inactive and deletes notifications and applications", () => {
		expect(anonymize.body).toMatch(
			/update public\.properties set status = 'inactive'/,
		);
		expect(anonymize.body).toMatch(/delete from public\.notifications /);
		expect(anonymize.body).toMatch(/delete from public\.rental_applications /);
		// Funnel events stay as anonymous counts, unlinked (privacy policy §6).
		expect(anonymize.body).toMatch(
			/update public\.analytics_events set user_id = null where user_id = p_user_id/,
		);
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(
			"your properties are marked inactive, and your notifications, rental applications, imported bank transactions, property key dates and communication history with tenants are deleted.",
		);
	});

	// P0-4: the campaign record a sign-up saved goes with the account, and
	// the sign-in's own copy (auth.users metadata) with the sign-in.
	it("deletes the sign-up campaign record", () => {
		expect(anonymize.body).toMatch(
			/delete from public\.signup_attribution where user_id = p_user_id;/,
		);
		const privacy = readFileSync(
			join(ROOT, "src/app/privacy/page.tsx"),
			"utf8",
		).replace(/\s+/g, " ");
		expect(privacy).toContain(
			"The campaign record saved with your new account (Section 8) is kept while your account exists, and account deletion deletes it </li>",
		);
	});

	it("deletes the imported bank transactions, with their accounts and files", () => {
		expect(anonymize.body).toMatch(
			/delete from public\.bank_accounts where owner_user_id = p_user_id;/,
		);
	});

	// P0-5: the answers an owner sent from the feedback form go with the
	// account. The copy emailed to the support inbox does not, and the
	// privacy policy says both.
	it("deletes the feedback form answers", () => {
		expect(anonymize.body).toMatch(
			/delete from public\.owner_feedback where owner_user_id = p_user_id;/,
		);
		const privacy = readFileSync(
			join(ROOT, "src/app/privacy/page.tsx"),
			"utf8",
		).replace(/\s+/g, " ");
		expect(privacy).toContain(
			"The answers and rating you send from the feedback form in the app are kept while your account exists, and account deletion deletes them. The copy emailed to our support inbox when you sent them is not deleted with your account",
		);
	});

	// 66.4-22 review cycle 26: M2 stops the departing owner's recurring
	// expenses, and every text that lists what deletion does says so.
	it("deletes the communication history with tenants", () => {
		expect(anonymize.body).toMatch(
			/delete from public\.tenant_communications where owner_user_id = p_user_id;/,
		);
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(
			"communication history with tenants are deleted",
		);
	});

	it("deletes the property key dates", () => {
		expect(anonymize.body).toMatch(
			/delete from public\.property_key_dates where owner_user_id = p_user_id;/,
		);
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain("property key dates");
	});

	it("stops the recurring expenses", () => {
		expect(anonymize.body).toMatch(
			/update public\.expense_recurrences set active = false where owner_user_id = p_user_id/,
		);
		const stops = "Your recurring expenses stop, so no new entries are added.";
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(stops);
		expect(
			readFileSync(join(ROOT, "src/app/help/help-articles.ts"), "utf8"),
		).toContain(stops);
	});

	it("refuses while a paid plan is set to renew, and the request stops the renewal", () => {
		expect(anonymize.body).toMatch(
			/not coalesce\(subscription_cancel_at_period_end, false\)[\s\S]*set to renew/,
		);
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(
			"A paid plan stops renewing now.",
		);
	});

	it("keeps the leases, tenants, property records and money records for 7 years", () => {
		expect(anonymize.body).not.toMatch(KEPT_RECORDS);
		const purge = latestFunctionBody("purge_deleted_accounts");
		expect(purge.body).toMatch(/anonymized_at < now\(\) - interval '7 years'/);
		expect(purge.body).toMatch(/delete from public\.users where id/);
		expect(ACCOUNT_DELETION_COPY.confirmBody).toContain(
			"Your leases, tenants, maintenance requests, inspections, turnovers, vendors, documents, expenses, security deposits, late notices and rent records are kept for 7 years, then deleted.",
		);
	});
});

describe("both Danger Zones say it", () => {
	const panels: [string, () => ReactNode][] = [
		["AccountDataSection", () => createElement(AccountDataSection)],
		["GdprDataActions standalone", () => createElement(GdprDataActions)],
	];
	for (const [label, make] of panels) {
		it(`${label}: the intro and the confirmation`, async () => {
			renderWith(make(), null);
			expect(screen.getByText(ACCOUNT_DELETION_COPY.intro)).toBeInTheDocument();
			await userEvent.click(
				screen.getByRole("button", { name: /^delete (my )?account$/i }),
			);
			expect(
				screen.getByText(ACCOUNT_DELETION_COPY.confirmTitle),
			).toBeInTheDocument();
			expect(
				screen.getByText(ACCOUNT_DELETION_COPY.confirmBody),
			).toBeInTheDocument();
		});
	}

	it("GdprDataActions inline: the confirmation", async () => {
		renderWith(createElement(GdprDataActions, { variant: "inline" }), null);
		await userEvent.click(
			screen.getByRole("button", { name: /^delete account$/i }),
		);
		expect(
			screen.getByText(ACCOUNT_DELETION_COPY.confirmBody),
		).toBeInTheDocument();
	});
});

/** Each exported owner table's columns, as readOwnerExportTables asks for them. */
async function exportedColumns(): Promise<Map<string, string>> {
	const columns = new Map<string, string>();
	await readOwnerExportTables(
		readAllPages,
		async ({ table, columns: cols }) => {
			columns.set(table, cols);
			return { data: [], error: null };
		},
	);
	return columns;
}

const LEFT_OUT =
	"The rent ledger, recorded security deposits, late notices, inspections, turnovers, vendors, rental applications, imported bank transactions, the terms you accepted at sign-up and your feedback form answers aren't included either.";

describe("the export copy names what export-user-data returns", () => {
	// It said "Export all your account data including properties, tenants,
	// leases, and payment history"; the function reads no rent ledger,
	// inspections, vendors or applications, and lists documents without files.
	it("lists the function's tables and nothing it leaves out", async () => {
		const fn = readFileSync(
			join(ROOT, "supabase/functions/export-user-data/index.ts"),
			"utf8",
		);
		// The profile is the one table the function reads itself; every owner
		// table it exports is read through readOwnerExportTables (66.4-22
		// review cycle 4), each with its columns.
		const direct = [...fn.matchAll(/\.from\("([a-z_]+)"\)/g)].map((m) => m[1]);
		const columns = await exportedColumns();
		expect([...new Set([...direct, ...columns.keys()])].sort()).toEqual([
			"documents",
			"expense_recurrences",
			"expenses",
			"leases",
			"maintenance_requests",
			"properties",
			"property_key_dates",
			"tenant_communications",
			"tenants",
			"units",
			"users",
		]);
		expect(columns.get("documents")).toBe(
			"id, document_type, file_path, created_at",
		);
		renderWith(createElement(AccountDataSection), null);
		expect(
			screen.getByText(
				"Download your profile, properties, units, tenants, leases, maintenance requests, expenses, recurring expenses, property key dates, communication history with tenants and document list as a JSON file.",
			),
		).toBeInTheDocument();
	});

	// 66.4 (Pitfall 10): the export read expenses through the owner's
	// maintenance requests, so every expense with no request (a property tax
	// bill, a mortgage payment) was silently left out of a GDPR export. It now
	// reads them by owner, as every sibling table is read, and adds the
	// recurring rules; review cycle 4 pages each past max_rows.
	it("reads every expense and recurring expense by owner", async () => {
		const fn = readFileSync(
			join(ROOT, "supabase/functions/export-user-data/index.ts"),
			"utf8",
		);
		expect(fn).not.toContain('.in("maintenance_request_id"');
		// Every exported table is read by the validated owner, in keyset pages.
		expect(fn).toMatch(
			/\.from\(table\)\s*\.select\(columns\)\s*\.eq\("owner_user_id", userId\);\s*if \(afterId !== null\) query = query\.gt\("id", afterId\);\s*return await query\.order\("id", \{ ascending: true \}\)\.limit\(limit\);/,
		);
		expect(fn).not.toContain(".limit(10000)");
		const columns = await exportedColumns();
		expect(columns.get("expenses")).toBe(
			"id, amount, vendor_name, category, description, expense_date, property_id, unit_id, maintenance_request_id, recurrence_id, split_id, status, created_at",
		);
		expect(columns.get("expense_recurrences")).toBe(
			"id, property_id, unit_id, category, vendor_name, amount, description, frequency, start_date, end_date, next_due_date, active, created_at, updated_at",
		);
		expect(fn).toMatch(/\.\.\.tables,/);
	});

	it("the help article lists expenses and recurring expenses in the export", () => {
		const help = readFileSync(
			join(ROOT, "src/app/help/help-articles.ts"),
			"utf8",
		);
		expect(help).toContain(LEFT_OUT);
		expect(help).toContain(
			"You get a JSON file with your profile, properties, units, tenants, leases, maintenance requests, expenses and recurring expenses, your property key dates, your communication history with tenants, and the list of your documents.",
		);
	});
});

describe("the legal pages say what the deletion job and the export do", () => {
	const anonymize = latestFunctionBody("anonymize_deleted_user");
	/** A page's text with JSX line wrapping collapsed. */
	const pageText = (file: string) =>
		readFileSync(join(ROOT, file), "utf8").replace(/\s+/g, " ");
	const privacy = pageText("src/app/privacy/page.tsx");
	const terms = pageText("src/app/terms/page.tsx");

	it("the privacy policy's deleted accounts are what the job removes and keeps", () => {
		expect(anonymize.body).not.toMatch(KEPT_RECORDS);
		expect(anonymize.body).toMatch(/delete from public\.activity /);
		expect(anonymize.body).toMatch(/delete from public\.user_preferences /);
		expect(anonymize.body).toMatch(
			/delete from public\.notification_settings /,
		);
		expect(privacy).toContain(
			"Account deletion runs 30 days after you request it, and waits while any of your leases is active. It deletes your sign-in account, name, email, phone, profile photo and emergency contact, marks your properties inactive, stops your recurring expenses, and deletes your activity history, notifications, notification preferences and settings, rental applications, imported bank transactions with their file and account names, property key dates, and your communication history with tenants. Your property photos are deleted 30 days after your properties are marked inactive. Your leases, tenants, units, maintenance requests, inspections, turnovers, vendors, documents and their files, expenses, security deposit records, late notices and rent records are kept for 7 years after that, for tax and legal claims, and then deleted",
		);
		expect(privacy).toContain(
			"Your expenses, security deposit records and rent records are kept while your account exists, and for 7 years after account deletion",
		);
	});

	it("the privacy policy's export is the function's tables", () => {
		expect(privacy).toContain(
			"You can download your profile, properties, units, tenants, leases, maintenance requests, expenses, recurring expenses, property key dates, communication history with tenants and document list as a JSON file from your account settings",
		);
	});

	it("Settings' export and deletion request are open whatever the subscription, as the proxy does", () => {
		const proxy = readFileSync(join(ROOT, "src/proxy.ts"), "utf8");
		expect(proxy).toMatch(
			/const SUBSCRIPTION_EXEMPT_PREFIXES = \["\/settings"\] as const;/,
		);
		expect(proxy).toMatch(/!isSubscriptionExempt\(pathname\)/);
		expect(privacy).toContain(
			"as a JSON file from your account settings at any time, including after your subscription or trial ends.",
		);
		expect(privacy).toContain(
			"You can request deletion of your account from your account settings at any time, including after your subscription or trial ends, or by contacting us at",
		);
		const faqs = readFileSync(join(ROOT, "src/data/faqs.ts"), "utf8");
		expect(faqs).toContain(
			"In Settings you can download your data or request account deletion at any time, including after your plan or trial ends. Deletion runs 30 days after the request, waits while a lease is active, and can be cancelled until then.",
		);
	});

	// Owner, 2026-11-09 ("Rewrite to match"), Part 8l: 7.2 said records could
	// be updated "directly through the platform", false once the plan or trial
	// ends: the proxy then closes every owner page but Settings, where the
	// General tab still edits the email, the phone and the emergency contact.
	it("privacy 7.2 says what can still be edited after a plan or trial ends, as Settings does", () => {
		const proxy = readFileSync(join(ROOT, "src/proxy.ts"), "utf8");
		expect(proxy).toMatch(
			/const SUBSCRIPTION_EXEMPT_PREFIXES = \["\/settings"\] as const;/,
		);
		const general = readFileSync(
			join(ROOT, "src/components/settings/general-settings.tsx"),
			"utf8",
		);
		expect(general).toMatch(/id="contactEmail"/);
		expect(general).toMatch(/id="phone"/);
		expect(general).toMatch(/<OwnerEmergencyContactSection \/>/);
		expect(privacy).toContain(
			"You can update your account information, property data and tenant records in the app while you have an active subscription or trial. After your subscription or trial ends, Settings stays open, and there you can still change your email address, phone number and emergency contact.",
		);
	});

	it("deletion is a request that runs after 30 days, in both documents", () => {
		expect(privacy).toContain(
			"Deletion runs 30 days after the request, and you can cancel it until then; Section 6 describes what it removes and what it keeps.",
		);
		expect(terms).toContain(
			"describes (Section 7.3); deletion runs 30 days after the request.",
		);
	});
});

describe("no copy claims a deletion, a retention limit or an export the code does not do", () => {
	/** Phrases that state something no code does. */
	const FALSE_CLAIMS = [
		/all associated data/i,
		/all your data will be/i,
		/all your account data/i,
		/permanently anonymi[sz]ed/i,
		/will be permanently deleted/i,
		/data will be deleted on/i,
		/30-day retention window/i,
		/data stays for 30 days/i,
		/keep your account when/i,
		/GDPR-compliant/i,
		/Cannot delete account with/i,
		/deleted within 90 days/i,
		/retained for 7 years/i,
		/export your data at any time/i,
		/delete your account and associated data/i,
		/comply with GDPR/i,
		/backups for up to 90 days/i,
		/backups are retained for 90 days/i,
		/terminate your account at any time/i,
		// Settings, its export and its deletion request are not gated by the
		// subscription (owner, 2026-11-09, Part 8k).
		/while your subscription or trial is active/i,
		/to open the app again/i,
		// A lapsed owner reaches only Settings and the plan pages, not a
		// "premium"-less app; a plan opens the features it includes, not all
		// of them (Part 8l).
		/premium features are disabled/i,
		/unlock premium features/i,
		// Any subscription or plan that unlocks "all" or "every" feature,
		// wherever the plans differ: it read "unlock all features", and the
		// no-subscription banner "unlock all property management features"
		// (main session, Part 8o).
		/unlock(?:s|ing)? (?:all|every)\b/i,
		/full access to all features/i,
		/all premium features/i,
		// Records are edited in the app with a plan or trial; after it ends
		// only Settings is open (owner, 2026-11-09, Part 8l).
		/records directly through the platform/i,
		// The subscription is canceled only when every retry fails (Stripe's
		// Revenue recovery settings, owner, 2026-11-09), so no copy says access
		// is lost "when" it is canceled, as if that were certain (main session,
		// Part 8m).
		/when your subscription is cancell?ed/i,
		/losing access when/i,
		// The emails (main session, Part 8n): the paid features stop while
		// past due, not after a cancellation; the trial email reaches owners
		// with a payment method too.
		/premium features will be disabled/i,
		/your subscription will be cancell?ed and/i,
		/otherwise your subscription will be cancell?ed/i,
		/keep uninterrupted access/i,
		// After a failed payment (owner, 2026-11-09, Part 8o): the paid
		// features pause at the first failure, not after "continued" ones, and
		// a canceled subscription is not made active again (a plan is chosen).
		/continued payment failure/i,
		/until your subscription is active again/i,
		// Stripe sends the trial-ending event with less than 3 days left too
		// (main session, Part 8o).
		/trial ends in 3 days/i,
	];

	function sources(dir: string): string[] {
		return readdirSync(dir).flatMap((name) => {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) {
				return name === "__tests__" || name === "test" || name === "tests"
					? []
					: sources(path);
			}
			return /\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name)
				? [path]
				: [];
		});
	}

	function scan(dir: string): string[] {
		const hits: string[] = [];
		for (const path of sources(join(ROOT, dir))) {
			const file = relative(ROOT, path);
			// JSX and email templates wrap a sentence over lines: read it whole.
			const text = readFileSync(path, "utf8").replace(/\s+/g, " ");
			for (const claim of FALSE_CLAIMS) {
				if (claim.test(text)) hits.push(`${file} ${claim}`);
			}
		}
		return hits;
	}

	it("finds none in src, the legal pages included", () => {
		expect(scan("src")).toEqual([]);
	});

	it("finds none in supabase/functions, the emails included", () => {
		expect(scan("supabase/functions")).toEqual([]);
	});
});
