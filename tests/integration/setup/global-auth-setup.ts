/**
 * Vitest globalSetup — runs ONCE before any test file forks spawn.
 *
 * Signs in every synthetic test user with a single auth API call per user,
 * persists the access + refresh tokens to a tmp file. Test files then read
 * the file and restore the session via `client.auth.setSession()` — which
 * does NOT hit the auth endpoint.
 *
 * Before this setup the RLS suite did `signInWithPassword` per test file
 * (31 files × 2 owners ≈ 62 sign-ins concentrated in <30s), regularly
 * tripping Supabase's ~45-per-minute auth rate limit. With globalSetup we
 * sign in once per owner — 2 sign-ins total for the whole suite.
 *
 * Path discipline: writes to `os.tmpdir()` (process-wide tmp) rather than
 * the repo so concurrent CI runs of different branches don't collide.
 */

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { removeRunActivity } from "../rls/_helpers/remove-run-activity";
import { describeAuthError } from "./auth-error";
import { REPO_ROOT } from "./env-loader";

export const SESSION_CACHE_PATH = join(
	tmpdir(),
	`tenant-flow-test-sessions-${process.env["GITHUB_RUN_ID"] ?? process.pid}.json`,
);

interface CachedSession {
	access_token: string;
	refresh_token: string;
}

type SessionCache = Record<string, CachedSession>;

interface SignedIn {
	client: SupabaseClient;
	userId: string;
	session: CachedSession;
}

async function signInOnce(
	supabaseUrl: string,
	supabaseKey: string,
	email: string,
	password: string,
): Promise<SignedIn> {
	const client = createClient(supabaseUrl, supabaseKey);
	const { data, error } = await client.auth.signInWithPassword({
		email,
		password,
	});
	if (error) {
		// Structured fields, not just .message -- see describeAuthError. This is
		// the line that distinguishes a wrong secret (invalid_credentials) from
		// a rate limit (over_request_rate_limit) from a network failure, and it
		// is the first thing anyone reads when the whole suite goes red.
		throw new Error(
			`globalSetup: failed to sign in as ${email}: ${describeAuthError(error)}`,
			{ cause: error },
		);
	}
	if (!data.session) {
		throw new Error(`globalSetup: no session returned for ${email}`);
	}
	return {
		client,
		userId: data.session.user.id,
		session: {
			access_token: data.session.access_token,
			refresh_token: data.session.refresh_token,
		},
	};
}

/**
 * The variables the suite cannot run without, read from the environment
 * (CI secrets) or the checkout's `.env.local` / `.env` (`env-loader.ts`).
 */
const REQUIRED_ENV = [
	"NEXT_PUBLIC_SUPABASE_URL",
	"NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
	"E2E_OWNER_EMAIL",
	"E2E_OWNER_PASSWORD",
	"E2E_OWNER_B_EMAIL",
	"E2E_OWNER_B_PASSWORD",
] as const;

type RequiredEnv = (typeof REQUIRED_ENV)[number];

/**
 * Throws naming every unset or empty variable (names only, never a value),
 * and where they are read from, so one run says everything to add.
 */
function assertRequiredEnv(): void {
	const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
	if (missing.length > 0) {
		throw new Error(
			`globalSetup: missing ${missing.join(", ")}. Set them in the environment or in ${REPO_ROOT}/.env.local; for a test account whose password nobody has, run "bun scripts/rotate-test-account-password.ts <owner-a|owner-b|admin>".`,
		);
	}
}

/** A required variable, after `assertRequiredEnv` has checked it is set. */
function requiredEnv(name: RequiredEnv): string {
	return process.env[name] ?? "";
}

export default async function setup(): Promise<() => Promise<void>> {
	assertRequiredEnv();
	const supabaseUrl = requiredEnv("NEXT_PUBLIC_SUPABASE_URL");
	const supabaseKey = requiredEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");

	const cache: SessionCache = {};
	// A minute early, for a runner whose clock is ahead of the database's.
	const startedAt = new Date(Date.now() - 60_000);

	// Owner A + Owner B — always required (checked above).
	const ownerAEmail = requiredEnv("E2E_OWNER_EMAIL");
	const ownerAPassword = requiredEnv("E2E_OWNER_PASSWORD");
	const ownerBEmail = requiredEnv("E2E_OWNER_B_EMAIL");
	const ownerBPassword = requiredEnv("E2E_OWNER_B_PASSWORD");
	const ownerA = await signInOnce(
		supabaseUrl,
		supabaseKey,
		ownerAEmail,
		ownerAPassword,
	);
	cache[ownerAEmail] = ownerA.session;
	const ownerB = await signInOnce(
		supabaseUrl,
		supabaseKey,
		ownerBEmail,
		ownerBPassword,
	);
	cache[ownerBEmail] = ownerB.session;

	// Tenant + admin — optional, only sign in if env is set.
	const tenantEmail = process.env["E2E_TENANT_EMAIL"];
	const tenantPassword = process.env["E2E_TENANT_PASSWORD"];
	if (tenantEmail && tenantPassword) {
		const tenant = await signInOnce(
			supabaseUrl,
			supabaseKey,
			tenantEmail,
			tenantPassword,
		);
		cache[tenantEmail] = tenant.session;
	}
	const adminEmail = process.env["E2E_ADMIN_EMAIL"];
	const adminPassword = process.env["E2E_ADMIN_PASSWORD"];
	if (adminEmail && adminPassword) {
		const admin = await signInOnce(
			supabaseUrl,
			supabaseKey,
			adminEmail,
			adminPassword,
		);
		cache[adminEmail] = admin.session;
	}

	writeFileSync(SESSION_CACHE_PATH, JSON.stringify(cache), "utf-8");
	process.env["TEST_SESSION_CACHE_PATH"] = SESSION_CACHE_PATH;

	// Vitest expects globalSetup to return a teardown function.
	return async () => {
		for (const owner of [ownerA, ownerB]) {
			await removeRunActivity(owner.client, owner.userId, startedAt);
		}
		// Intentionally leave the cache file on disk — Supabase will GC sessions
		// after their natural TTL, and a stale read on the next run is handled by
		// the fallback `signInWithPassword` path in `createTestClient`.
	};
}
