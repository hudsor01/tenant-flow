import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

/**
 * Playwright Configuration - TenantFlow E2E Tests
 *
 * Following official Playwright documentation patterns:
 * @see https://playwright.dev/docs/test-configuration
 * @see https://playwright.dev/docs/auth
 * @see https://playwright.dev/docs/test-webserver
 *
 * Environment Variables:
 * This config loads .env.test for local Supabase configuration.
 * @see https://nextjs.org/docs/pages/guides/environment-variables
 */

// ESM-compatible __dirname
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env.test for test environment variables
// Use override: true to ensure local Supabase URLs
dotenv.config({ path: path.join(__dirname, ".env.test"), override: true });

// Dedicated test port to avoid conflicts with development servers
const TEST_FRONTEND_PORT = 3050;
const TEST_FRONTEND_URL = `http://localhost:${TEST_FRONTEND_PORT}`;

// Supabase configuration: CI sets both from repository variables; locally
// they come from .env.test (loaded above). The publishable key has NO literal
// fallback -- a key belongs in the environment, never in a tracked file, and
// the old fallback (the local stack's legacy demo JWT) could not authenticate
// against the hosted project anyway, where legacy JWT keys are disabled.
const LOCAL_SUPABASE_URL =
	process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const LOCAL_SUPABASE_PUBLISHABLE_KEY =
	process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";

// A missing key must not break IMPORTING this file (typecheck, `--list`, and a
// run that reuses a server already on :3050 need no key). It fails only when
// Playwright has to START the app server, with a message that names the fix.
const MISSING_PUBLISHABLE_KEY_MESSAGE =
	"NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set. Set it in the environment or in tests/e2e/.env.test before starting the e2e web server.";

const OWNER_AUTH_FILE = path.join(__dirname, "playwright/.auth/owner.json");

export default defineConfig({
	// ===================
	// Test Organization
	// ===================
	testDir: "./tests",
	testMatch: ["**/*.e2e.spec.ts", "**/*.spec.ts"],
	testIgnore: [
		"**/staging/**",
		"**/production/**",
		"**/fixtures/**",
		"**/_archived/**",
	],

	// ===================
	// Timeouts
	// ===================
	timeout: 30_000, // 30s per test
	expect: {
		timeout: 5_000, // 5s for assertions
		toHaveScreenshot: {
			maxDiffPixels: 100,
			animations: "disabled",
		},
	},

	// ===================
	// Execution Strategy
	// ===================
	fullyParallel: true,
	// Stop-on-first-failure is a DEBUGGING posture (it is what `--debug`
	// sets). In CI it meant one failing spec aborted the run and hid every
	// other failure behind "Testing stopped early after 1 maximum allowed
	// failures". 0 is Playwright's default: run everything, report everything.
	maxFailures: process.env.CI ? 0 : 1,
	// With maxFailures 0, a SYSTEMIC failure (broken build, dead auth) no
	// longer stops after the first spec -- every test x 3 attempts could run
	// past the job's `timeout-minutes: 15`. GitHub then CANCELS the job
	// mid-run: no Playwright summary, no honest end state. Playwright's
	// globalTimeout ends the run itself ("timedout"), still calls every
	// reporter's onEnd so the github reporter's annotations reach the job
	// log -- the only triage surface while nothing is uploaded -- and exits
	// 1: a FAILED job with a cause, not a cancelled one, with budget left
	// for the always() revoke step. The deadline is armed BEFORE the
	// webServer plugin starts, so these 11 min include `next build && next
	// start` plus the suite. Measured on CI at 3977aa58d (260 tests): 7.5 min,
	// 72 s of it build and start; the 9 min this was then left 1.5 min of
	// headroom, and the suite has grown since (313 tests at fix round 4,
	// about 8.1 min by the same per-test cost). The webServer `timeout:
	// 240_000` below is a ceiling, not a measurement. Job budget: setup
	// (27 s measured) + 11 min + revoke (<= 2.4 min worst case for one
	// account) = 13.9 min, inside `timeout-minutes: 15`. 0 (the default)
	// locally.
	globalTimeout: process.env.CI ? 11 * 60_000 : 0,
	workers: process.env.CI ? 2 : 1, // Single worker locally for sequential debugging
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,

	// ===================
	// Reporters
	// @see https://playwright.dev/docs/test-reporters
	// ===================
	reporter: process.env.CI
		? [
				["github"],
				["html", { open: "never", outputFolder: "playwright-report" }],
				["json", { outputFile: "test-results/results.json" }],
				["junit", { outputFile: "test-results/junit.xml" }],
			]
		: [
				["list", { printSteps: true }],
				["html", { open: "on-failure", outputFolder: "playwright-report" }],
			],

	// ===================
	// Global Settings
	// @see https://playwright.dev/docs/api/class-testoptions
	// ===================
	use: {
		// Base URL - all page.goto() calls will be relative to this
		baseURL: TEST_FRONTEND_URL,

		// Bypass CSP to allow test scripts to run
		// @see https://playwright.dev/docs/api/class-browser#browser-new-context-option-bypass-csp
		bypassCSP: true,

		// Recording options.
		//
		// NO TRACES ANYWHERE WHILE CI AUTHENTICATES AGAINST PRODUCTION. A trace
		// stores every fill() value as text, so a retry of any spec that types a
		// credential writes it into test-results/ in cleartext -- and no session
		// revoke can undo a leaked password. This was set on the `smoke` project
		// alone, on the stated ground that it was "the one project that types the
		// secret"; it is not. `chromium` has no testMatch, so it collects the same
		// critical-paths.smoke.spec.ts (7 tests, confirmed with --list) and
		// inherited on-first-retry, and `owner-axe` -- which CI does run -- traces
		// a live production apply token. An invariant that depends on which
		// --project flags a workflow happens to pass is not an invariant.
		// Screenshots and video stay, but they are not credential-free: a password
		// input renders masked while the EMAIL field renders in cleartext, so they
		// still carry one half of the pair. The only thing keeping them private is
		// that ci-cd.yml uploads nothing -- which is also why that file says a
		// screenshot or video of a production login carries live credentials.
		// Traces are different in kind: they store every typed value as text, which
		// no browser masks. They come back when the stack is hermetic and the
		// credentials belong to a throwaway database.
		//
		// `playwright.config.prod.ts` was deleted with this setting, not merely
		// edited: `tests/e2e/tests/production/` no longer exists, so the only specs
		// its testMatch still collected were these smoke tests -- it collected the
		// login spec with trace "retain-on-failure", which is the production
		// password in a trace, one --config flag away. Its `baseURL` is NOT part of
		// that story: every smoke spec builds absolute URLs from
		// `PLAYWRIGHT_BASE_URL || "http://localhost:3050"`, and an absolute URL
		// discards baseURL, so that config never pointed these specs anywhere. The
		// credential is production-issued wherever the form is served.
		trace: "off",
		screenshot: "only-on-failure",
		video: "retain-on-failure",

		// Action timeouts
		actionTimeout: 10_000,
		navigationTimeout: 30_000,

		// Consistency across runs
		locale: "en-US",
		timezoneId: "America/Chicago",
		viewport: { width: 1280, height: 720 },

		// Always headless (use --headed flag to override)
		headless: true,

		// Note: Removed x-playwright-test header - not in CORS allowed headers
	},

	// ===================
	// Projects
	// @see https://playwright.dev/docs/auth
	// @see https://playwright.dev/docs/test-projects
	// ===================
	projects: [
		// ─────────────────────────────────────────
		// SETUP: Authenticate owner once, persist storageState (runs first)
		//
		// testMatch /auth-api\.setup\.ts/ -> tests/auth-api.setup.ts, which runs
		// loginAsOwner and saves the @supabase/ssr session cookies via
		// page.context().storageState(). The owner / firefox / chromium /
		// mobile-chrome projects below consume that storageState. This path is
		// NOT exercised in CI — CI authenticates the dashboard a11y sweep via the
		// `owner-axe` project (in-test loginAsOwner, no storageState).
		// ─────────────────────────────────────────
		{
			name: "setup-owner",
			testMatch: /auth-api\.setup\.ts/,
			retries: 2,
		},

		// ─────────────────────────────────────────
		// OWNER: Owner dashboard tests (authenticated)
		// ─────────────────────────────────────────
		{
			name: "owner",
			use: {
				...devices["Desktop Chrome"],
				storageState: OWNER_AUTH_FILE,
			},
			dependencies: ["setup-owner"],
			testMatch: ["**/owner/**/*.spec.ts"],
			// dashboard-a11y + dashboard-smoke self-authenticate via loginAsOwner
			// (no storageState) and run under owner-axe — exclude them here.
			testIgnore: [
				"**/owner/dashboard-a11y.e2e.spec.ts",
				"**/owner/dashboard-smoke.e2e.spec.ts",
				// Phase 66 applications spec: same in-test loginAsOwner pattern, and
				// its beforeAll seeds a PRODUCTION row. Running it once under
				// owner-axe rather than three times across owner/firefox/mobile-chrome
				// is both the CI-gating placement and the bound on that write.
				"**/owner/applications.spec.ts",
				// Phase 66.2 sidebar spec — owner-axe only, see the note there.
				"**/owner/app-shell-sidebar.spec.ts",
				// 66.2-39 fix round 4, Part 8h — owner-axe only, see the note there.
				"**/owner/properties-table-a11y.e2e.spec.ts",
			],
		},

		// ─────────────────────────────────────────
		// OWNER-AXE: dashboard a11y + 375px sweep (POLISH-05/06) AND the
		// POLISH-09 /dashboard smoke (CI: --project=owner-axe).
		// NO storageState — both specs authenticate in-test via loginAsOwner,
		// which injects the @supabase/ssr session as cookies onto each fresh
		// per-test context before the first navigation. No setup-owner dependency.
		// ─────────────────────────────────────────
		{
			name: "owner-axe",
			use: {
				...devices["Desktop Chrome"],
			},
			testMatch: [
				"**/owner/dashboard-a11y.e2e.spec.ts",
				"**/owner/dashboard-smoke.e2e.spec.ts",
				// Phase 52 notification-stack smoke — self-authenticates via
				// loginAsOwner (no storageState), so it gates the PR under CI's
				// `--project=owner-axe` e2e-smoke run rather than only matching the
				// non-CI `chromium` project.
				"**/notifications.spec.ts",
				// Phase 56 reporting-hub smoke (RPTHUB-04) — self-authenticates via
				// loginAsOwner (no storageState), so it gates the PR under CI's
				// `--project=owner-axe` e2e-smoke run rather than only matching the
				// non-CI `chromium` project. This project is an explicit filename
				// allowlist, not a glob: dropping this entry silently removes the
				// gate that permitted deleting the legacy financials route tree
				// (plan 56-07) and that still guards the hub replacing it.
				"**/reports-hub.spec.ts",
				// Phase 65 documents-landing smoke (DOCS-01) — self-authenticates via
				// loginAsOwner (no storageState). Before this entry the landing had
				// NO rendered coverage anywhere: its layout was checked once by a
				// throwaway harness that was never committed, and /documents sits
				// behind the auth gate so an unauthenticated probe can only ever see
				// the 307. It carries the only assertions on measured geometry (the
				// medallion ladder and the Band 3 column collapse), which jsdom
				// cannot produce at all.
				"**/documents-hub.spec.ts",
				// Phase 66 owner-surface geometry (plan 66-17, UI-SPEC §E rows E-17 to
				// E-21) — self-authenticates via loginAsOwner (no storageState). It
				// carries the ONLY computed-style assertions on the queue row's colour
				// and text-decoration and on the list's padding/margin, which is the
				// exact defect class Phase 65 shipped and which a class-presence unit
				// test cannot decide: the classes were present in the broken build too,
				// and the question is only ever whether they beat the unscoped
				// `@layer base` rules in globals.css. Listing it here is what makes it
				// gate a PR — CI runs `--project=owner-axe` and never runs `owner`.
				"**/owner/applications.spec.ts",
				// Phase 66.2 wave 6 owner Sidebar proofs (UI-SPEC S-10) —
				// self-authenticates via loginAsOwner (no storageState). It carries the
				// ONLY real-browser proofs of the canonical owner Sidebar: the cascade
				// against the `@layer base` list and link rules, the rail and sheet
				// geometry, Radix focus trapping and hideOthers, the collapsed rail's
				// `inert`, and the SSR `sidebar_state` cookie state against hydration.
				// jsdom can decide none of them. Listing it here is what makes it gate
				// a PR — CI runs `--project=owner-axe` and never runs `owner`.
				"**/owner/app-shell-sidebar.spec.ts",
				// 66.2-39 fix round 4, Part 8h: the /properties table view, which no
				// URL names, by axe at 320 and 1280 (CI's axe runs saw /dashboard and
				// the shell only). Listing it here is what makes it gate a PR.
				"**/owner/properties-table-a11y.e2e.spec.ts",
				// Phase 66.2 WCAG 1.4.10 reflow sweep (fix round 1, part F) — every
				// owner page at 320px, self-authenticating via loginAsOwner (no
				// storageState). Listed here so it gates a PR; the public half runs
				// under the `public` project (tests/public/reflow-320.spec.ts).
				"**/owner-reflow-320.spec.ts",
				// Phase 66.5 rent roll smoke (ROLL-01, UI-SPEC Accessibility
				// Contract) — self-authenticates via loginAsOwner (no storageState).
				// axe over /rent-roll at 320 and 1280 and its 320px reflow, read-only
				// (writes are blocked in-test). Listing it here is what makes it gate
				// a PR — CI runs `--project=owner-axe` and never runs `chromium`.
				"**/rent-roll.spec.ts",
				// v11.0: a file chosen on /import and /bank-import, read, previewed,
				// saved and matched. Everywhere else those pages are only measured
				// (owner-reflow-320) or tested in jsdom, with no real file input.
				"**/file-imports.spec.ts",
			],
		},

		// ─────────────────────────────────────────
		// CHROMIUM: Other authenticated tests
		// ─────────────────────────────────────────
		{
			name: "chromium",
			use: {
				...devices["Desktop Chrome"],
				storageState: OWNER_AUTH_FILE,
			},
			dependencies: ["setup-owner"],
			testIgnore: [
				"**/*.setup.ts",
				"**/public/**",
				"**/owner/**",
				// Owns its own in-test loginAsOwner; runs under owner-axe only so it
				// does not double-execute under the storageState chromium project.
				"**/notifications.spec.ts",
				"**/reports-hub.spec.ts",
				"**/documents-hub.spec.ts",
				"**/owner-reflow-320.spec.ts",
				"**/rent-roll.spec.ts",
				"**/file-imports.spec.ts",
			],
		},

		// ─────────────────────────────────────────
		// SMOKE: Critical path tests (no auth - tests login flow)
		// ─────────────────────────────────────────
		{
			name: "smoke",
			use: {
				...devices["Desktop Chrome"],
				storageState: { cookies: [], origins: [] }, // No auth - tests login flow
				// This spec types E2E_OWNER_PASSWORD into the real login form. Traces
				// are off for every project (see `use` above) -- do not re-enable one
				// here, or on any project that collects this file, while CI runs
				// against production.
			},
			testMatch: ["**/smoke/**/*.spec.ts"],
			testIgnore: ["**/minimal.smoke.spec.ts"], // This test requires pre-auth, runs in chromium project
		},

		// ─────────────────────────────────────────
		// PUBLIC: No auth required
		// ─────────────────────────────────────────
		{
			name: "public",
			use: {
				...devices["Desktop Chrome"],
				storageState: { cookies: [], origins: [] }, // Explicitly no auth
			},
			testMatch: ["**/public/**/*.spec.ts", "**/*public*.spec.ts"],
		},

		// ─────────────────────────────────────────
		// FIREFOX: Cross-browser testing (owner tests only)
		// ─────────────────────────────────────────
		{
			name: "firefox",
			use: {
				...devices["Desktop Firefox"],
				storageState: OWNER_AUTH_FILE,
			},
			dependencies: ["setup-owner"],
			testMatch: ["**/owner/**/*.spec.ts"], // Owner tests for cross-browser
			// dashboard-a11y + dashboard-smoke self-authenticate via loginAsOwner
			// (no storageState) and run under owner-axe — exclude them here.
			testIgnore: [
				"**/owner/dashboard-a11y.e2e.spec.ts",
				"**/owner/dashboard-smoke.e2e.spec.ts",
				// Phase 66 applications spec — owner-axe only, see the note there.
				"**/owner/applications.spec.ts",
				// Phase 66.2 sidebar spec — owner-axe only, see the note there.
				"**/owner/app-shell-sidebar.spec.ts",
				// 66.2-39 fix round 4, Part 8h — owner-axe only, see the note there.
				"**/owner/properties-table-a11y.e2e.spec.ts",
			],
		},

		// ─────────────────────────────────────────
		// MOBILE: Responsive testing (owner tests only)
		// ─────────────────────────────────────────
		{
			name: "mobile-chrome",
			use: {
				...devices["Pixel 5"],
				storageState: OWNER_AUTH_FILE,
			},
			dependencies: ["setup-owner"],
			testMatch: ["**/owner/**/*.spec.ts"], // Owner tests for responsive
			// dashboard-a11y + dashboard-smoke self-authenticate via loginAsOwner
			// (no storageState) and run under owner-axe — exclude them here.
			testIgnore: [
				"**/owner/dashboard-a11y.e2e.spec.ts",
				"**/owner/dashboard-smoke.e2e.spec.ts",
				// Phase 66 applications spec — owner-axe only, see the note there.
				"**/owner/applications.spec.ts",
				// Phase 66.2 sidebar spec — owner-axe only, see the note there.
				"**/owner/app-shell-sidebar.spec.ts",
				// 66.2-39 fix round 4, Part 8h — owner-axe only, see the note there.
				"**/owner/properties-table-a11y.e2e.spec.ts",
			],
		},
	],

	// ===================
	// Web Server
	// @see https://playwright.dev/docs/test-webserver
	// ===================
	// Local: `next dev --turbopack` (fast incremental rebuilds).
	// CI:    `next build && next start` (pre-compiled, sub-second page
	//        loads). PR #725 cycle-5 review traced ERR_ABORTED flakes
	//        across persona-consistency + critical-paths to JIT-compile
	//        contention — every route compiled on first request, 2-10s
	//        per route, 2 parallel workers serialized on the compiler.
	//        Switching CI to a production build eliminated the
	//        compile-time variability that was eating test budgets.
	webServer: [
		(() => {
			const sharedEnv = `export NODE_ENV='${process.env.CI ? "production" : "test"}' && export SKIP_ENV_VALIDATION='true' && export NEXT_PUBLIC_SUPABASE_URL='${LOCAL_SUPABASE_URL}' && export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='${LOCAL_SUPABASE_PUBLISHABLE_KEY}' && export NEXT_PUBLIC_APP_URL='${TEST_FRONTEND_URL}' && export NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY='pk_test_placeholder'`;
			// This command used to `rm -f .env.local` first -- deleting a
			// developer's local env file on every e2e run. The exported `sharedEnv`
			// chain and the `env:` block below already pin every value the server
			// needs, and Next's env loader
			// never overrides a variable that is already set in process.env, so
			// the deletion protected nothing and destroyed real configuration.
			const command = !LOCAL_SUPABASE_PUBLISHABLE_KEY
				? `echo '${MISSING_PUBLISHABLE_KEY_MESSAGE}' >&2 && exit 1`
				: process.env.CI
					? `rm -rf .next && bash -c "${sharedEnv} && npx next build && exec npx next start --port ${TEST_FRONTEND_PORT}"`
					: `rm -rf .next && bash -c "${sharedEnv} && exec npx next dev --turbopack --port ${TEST_FRONTEND_PORT}"`;
			return {
				command,
				url: TEST_FRONTEND_URL,
				// CI needs longer warm-up — `next build` runs once before serve.
				timeout: process.env.CI ? 240_000 : 120_000,
				reuseExistingServer: !process.env.CI,
				stdout: "pipe" as const,
				stderr: "pipe" as const,
				cwd: path.resolve(__dirname, "../.."),
				env: {
					NEXT_PUBLIC_SUPABASE_URL: LOCAL_SUPABASE_URL,
					NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: LOCAL_SUPABASE_PUBLISHABLE_KEY,
					NEXT_PUBLIC_APP_URL: TEST_FRONTEND_URL,
					NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_placeholder",
				},
			};
		})(),
	],

	// ===================
	// Output
	// ===================
	outputDir: "test-results/",
});
