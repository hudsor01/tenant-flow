import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

/**
 * Type-safe environment variables using @t3-oss/env-nextjs
 *
 * Features enabled:
 * - Build-time validation (imported in next.config.ts)
 * - Runtime validation on first import
 * - Server/client variable separation with type safety
 * - Custom error handlers for clear debugging
 * - Empty string as undefined (prevents "" from passing validation)
 *
 * @see https://env.t3.gg/docs/nextjs
 */
export const env = createEnv({
	/**
	 * Server-side environment variables (never exposed to browser)
	 * Access these only in Server Components, API routes, or server actions
	 */
	server: {
		NODE_ENV: z
			.enum(["development", "test", "production"])
			.default("development"),

		// Stripe secret key (server-only — never expose to browser).
		// `.trim()` first to survive the common Vercel-paste case where a
		// trailing newline gets captured and breaks the `sk_` prefix check.
		STRIPE_SECRET_KEY: z
			.string()
			.trim()
			.min(1, "STRIPE_SECRET_KEY is required")
			.startsWith("sk_", "Must be a Stripe secret key"),

		// Stripe price IDs — optional; canonical values live in src/config/pricing.ts.
		// Historical: these were validated as required, but no runtime code reads them.
		// Kept optional for future feature flags / env-driven price overrides.
		STRIPE_STARTER_MONTHLY: z.string().startsWith("price_").optional(),
		STRIPE_STARTER_ANNUAL: z.string().startsWith("price_").optional(),
		STRIPE_GROWTH_MONTHLY: z.string().startsWith("price_").optional(),
		STRIPE_GROWTH_ANNUAL: z.string().startsWith("price_").optional(),
		STRIPE_MAX_MONTHLY: z.string().startsWith("price_").optional(),
		STRIPE_MAX_ANNUAL: z.string().startsWith("price_").optional(),

		// NO SUPABASE SERVICE-ROLE / SECRET KEY HERE, DELIBERATELY. Nothing in
		// src/ reads one: the Next app talks to Supabase through the publishable
		// key plus RLS, and every privileged caller lives outside this schema --
		// edge functions receive SUPABASE_SERVICE_ROLE_KEY from the Supabase
		// platform, the RLS suites read SUPABASE_SERVICE_ROLE_KEY ??
		// SUPABASE_SECRET_KEY from CI secrets, and the blog scripts read it from
		// .env.local. The entry removed here was declared `optional()` with a
		// comment claiming the auth callback used it for invitation
		// auto-linking; the callback does not, and no file in src/ referenced it.
		//
		// Re-adding it would mean a server-side bypass of RLS inside the app,
		// which is the thing this project's security model is built to avoid.

		// Vercel auto-injected
		VERCEL_URL: z.string().optional(),
		VERCEL_ENV: z.enum(["development", "preview", "production"]).optional(),

		// Sentry (optional, only needed for source map uploads)
		SENTRY_ORG: z.string().optional(),
		SENTRY_PROJECT: z.string().optional(),
		SENTRY_AUTH_TOKEN: z.string().optional(),
	},

	/**
	 * Client-side environment variables (exposed to browser)
	 * Must be prefixed with NEXT_PUBLIC_
	 * These are inlined at build time - changes require rebuild
	 */
	client: {
		// z.url() with the message scoped to the format check: a missing value
		// keeps zod's "expected string" message, as the string schema's url
		// check did.
		NEXT_PUBLIC_APP_URL: z.url({
			error: (issue) =>
				issue.code === "invalid_format"
					? "NEXT_PUBLIC_APP_URL must be a valid URL"
					: undefined,
		}),

		NEXT_PUBLIC_SUPABASE_URL: z
			.url({
				error: (issue) =>
					issue.code === "invalid_format"
						? "NEXT_PUBLIC_SUPABASE_URL must be a valid URL"
						: undefined,
			})
			.refine(
				(url) =>
					url.includes("supabase.co") ||
					url.includes("supabase.in") ||
					url.includes("127.0.0.1") ||
					url.includes("localhost"),
				"Must be a Supabase URL or localhost",
			),

		NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
			.string()
			.min(1, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required"),

		NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z
			.string()
			.startsWith("pk_", "Stripe publishable key must start with pk_"),

		NEXT_PUBLIC_JWT_ALGORITHM: z
			.enum(["ES256", "RS256", "HS256"])
			.default("ES256"),

		// The Meta pixel's dataset id (pre-campaign fix list P0-1). Optional:
		// unset, the pixel and the sign-up event to Meta never run. Validated
		// here so a malformed value fails the build; the browser code reads
		// process.env directly (`#lib/analytics/meta-pixel`), not through this
		// schema, so no public page ships zod.
		NEXT_PUBLIC_META_PIXEL_ID: z
			.string()
			.trim()
			.regex(
				/^\d+$/,
				"NEXT_PUBLIC_META_PIXEL_ID must be the pixel's numeric ID",
			)
			.optional(),
	},

	/**
	 * Runtime environment variable mapping
	 * Required for Next.js tree-shaking - must explicitly destructure
	 */
	runtimeEnv: {
		// Server
		NODE_ENV: process.env.NODE_ENV,
		STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
		STRIPE_STARTER_MONTHLY: process.env.STRIPE_STARTER_MONTHLY,
		STRIPE_STARTER_ANNUAL: process.env.STRIPE_STARTER_ANNUAL,
		STRIPE_GROWTH_MONTHLY: process.env.STRIPE_GROWTH_MONTHLY,
		STRIPE_GROWTH_ANNUAL: process.env.STRIPE_GROWTH_ANNUAL,
		STRIPE_MAX_MONTHLY: process.env.STRIPE_MAX_MONTHLY,
		STRIPE_MAX_ANNUAL: process.env.STRIPE_MAX_ANNUAL,
		VERCEL_URL: process.env.VERCEL_URL,
		VERCEL_ENV: process.env.VERCEL_ENV,
		SENTRY_ORG: process.env.SENTRY_ORG,
		SENTRY_PROJECT: process.env.SENTRY_PROJECT,
		SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN,

		// Client
		NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
		NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
		NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
			process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
			process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
		NEXT_PUBLIC_JWT_ALGORITHM: process.env.NEXT_PUBLIC_JWT_ALGORITHM,
		NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
	},

	/**
	 * Skip validation for CI/testing when env vars may not be available
	 * Set SKIP_ENV_VALIDATION=true to bypass
	 */
	skipValidation:
		process.env.SKIP_ENV_VALIDATION === "true" ||
		process.env.npm_lifecycle_event === "lint",

	/**
	 * Treat empty strings as undefined
	 * Prevents `VAR=""` from passing required validation
	 * Recommended for all projects
	 */
	emptyStringAsUndefined: true,

	/**
	 * Custom validation error handler
	 * Provides clear, actionable error messages
	 */
	onValidationError: (issues) => {
		const formatted = issues
			.map((issue) => {
				const path = Array.isArray(issue.path)
					? issue.path.join(".")
					: String(issue.path);
				return `  - ${path}: ${issue.message}`;
			})
			.join("\n");

		// Include all details in the thrown error - no console needed
		throw new Error(
			`\nERROR: Invalid environment variables:\n\n${formatted}\n\nNOTE: Check your .env.local file or deployment configuration.\n`,
		);
	},

	/**
	 * Handler for accessing server variables on client
	 * Prevents accidental exposure of secrets
	 */
	onInvalidAccess: (variable) => {
		throw new Error(
			`ERROR: Attempted to access server-side environment variable "${variable}" on the client.\n` +
				`This variable is not prefixed with NEXT_PUBLIC_ and cannot be exposed to the browser.\n` +
				`If you need this value client-side, create a NEXT_PUBLIC_ version or fetch it from an API route.`,
		);
	},
});

/**
 * Type export for use in other files
 * Enables type-safe access to env vars throughout the app
 */
export type Env = typeof env;
