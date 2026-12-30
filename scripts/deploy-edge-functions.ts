#!/usr/bin/env bun
// Deploys all Edge Functions via Supabase Management API.
//
// Why this exists: the supabase CLI's `functions deploy` returned 401 on
// 2026-05-29 even with a valid PAT (`supabase projects list` succeeded in the
// same shell). The MCP server's deploy_edge_function works against the same
// backend, so the auth path the CLI takes is broken specifically for functions
// deploy. This script bypasses the CLI and hits the Management API directly.
//
// Usage:
//   SUPABASE_ACCESS_TOKEN=sbp_... bun scripts/deploy-edge-functions.ts
//
// Optional: pass function names to deploy a subset, e.g.
//   bun scripts/deploy-edge-functions.ts newsletter-subscribe resend-webhook

import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	ImportEscapesRootError,
	readBundleFile,
	walkImports,
} from "./edge-function-imports";

const PROJECT_REF = "bshjmbshupiibfiewpxb";
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const FUNCTIONS_ROOT = resolve(SCRIPT_DIR, "..", "supabase", "functions");
const DENO_JSON = join(FUNCTIONS_ROOT, "deno.json");

// verify_jwt matrix matches supabase/config.toml at HEAD `665c34cad`.
// Only download-documents-zip runs with verify_jwt=true.
const FUNCTIONS: Array<{
	slug: string;
	entrypoint: string;
	verify_jwt: boolean;
}> = [
	{ slug: "apply-token", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "auth-email-send", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "download-documents-zip", entrypoint: "index.ts", verify_jwt: true },
	{ slug: "export-report", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "export-user-data", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "generate-pdf", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "lease-signature", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "meta-capi", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "n8n-blog-ingest", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "newsletter-subscribe", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "resend-webhook", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-contact-email", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-feedback", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-lease-reminders", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-maintenance-email", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-owner-digest", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-rent-late-alerts", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-tenant-email", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "send-tenant-notice", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "sign-lease-token", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "storage-cleanup", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "stripe-billing-portal", entrypoint: "index.ts", verify_jwt: false },
	{
		slug: "stripe-cancel-subscription",
		entrypoint: "index.ts",
		verify_jwt: false,
	},
	{ slug: "stripe-checkout", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "stripe-webhooks", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "signup-email-status", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "track-event", entrypoint: "index.ts", verify_jwt: false },
	{ slug: "trial-lifecycle", entrypoint: "index.ts", verify_jwt: false },
];

const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
	console.error("SUPABASE_ACCESS_TOKEN is not set.");
	process.exit(1);
}

type EdgeFunction = (typeof FUNCTIONS)[number];

type Bundle = { ok: true; files: Set<string> } | { ok: false; message: string };

/**
 * Every file one function's deploy uploads: the entry, each file it reaches
 * through relative imports, and deno.json. Throws ImportEscapesRootError when
 * any of them resolves outside FUNCTIONS_ROOT (see edge-function-imports.ts).
 */
function bundleFor(fn: EdgeFunction): Bundle {
	const entryAbs = join(FUNCTIONS_ROOT, fn.slug, fn.entrypoint);
	if (!existsSync(entryAbs)) {
		return { ok: false, message: `entrypoint not found: ${entryAbs}` };
	}

	const walk = walkImports(entryAbs, FUNCTIONS_ROOT);
	for (const { spec, importedBy } of walk.unresolved) {
		console.warn(`  warn: unresolved import "${spec}" in ${importedBy}`);
	}
	// deno.json is always included so bare specifiers resolve.
	walk.files.add(DENO_JSON);
	return { ok: true, files: walk.files };
}

async function deployOne(
	fn: EdgeFunction,
	files: Set<string>,
): Promise<{ ok: boolean; message: string }> {
	const form = new FormData();
	form.append(
		"metadata",
		new Blob(
			[
				JSON.stringify({
					name: fn.slug,
					entrypoint_path: `source/functions/${fn.slug}/${fn.entrypoint}`,
					import_map_path: "source/functions/deno.json",
					verify_jwt: fn.verify_jwt,
				}),
			],
			{ type: "application/json" },
		),
		"metadata",
	);

	for (const abs of files) {
		const rel = relative(FUNCTIONS_ROOT, abs);
		const apiPath = `source/functions/${rel}`;
		form.append(
			"file",
			new Blob([readBundleFile(abs, FUNCTIONS_ROOT)], {
				type: "application/typescript",
			}),
			apiPath,
		);
	}

	const url =
		`https://api.supabase.com/v1/projects/${PROJECT_REF}` +
		`/functions/deploy?slug=${encodeURIComponent(fn.slug)}`;

	const res = await fetch(url, {
		method: "POST",
		headers: { Authorization: `Bearer ${token}` },
		body: form,
	});

	if (res.ok) {
		const body = (await res.json().catch(() => ({}))) as {
			version?: number;
			status?: string;
		};
		return {
			ok: true,
			message: `v${body.version ?? "?"} ${body.status ?? "DEPLOYED"}`,
		};
	}
	const errText = await res.text().catch(() => res.statusText);
	return { ok: false, message: `HTTP ${res.status}: ${errText}` };
}

async function main() {
	const filter = new Set(process.argv.slice(2));
	const targets = FUNCTIONS.filter((f) => !filter.size || filter.has(f.slug));
	if (!targets.length) {
		console.error("No matching functions to deploy.");
		process.exit(1);
	}

	// Every bundle is built before the first upload, so a file outside
	// supabase/functions stops the whole run with nothing deployed.
	const planned: Array<{ fn: EdgeFunction; bundle: Bundle }> = [];
	for (const fn of targets) {
		try {
			planned.push({ fn, bundle: bundleFor(fn) });
		} catch (err) {
			if (!(err instanceof ImportEscapesRootError)) throw err;
			console.error(
				`Deploy stopped, nothing uploaded. ${fn.slug}: ${err.message}`,
			);
			process.exit(1);
		}
	}

	console.log(`Deploying ${targets.length} function(s) to ${PROJECT_REF}\n`);

	const results: Array<{ slug: string; ok: boolean; message: string }> = [];
	for (const { fn, bundle } of planned) {
		process.stdout.write(
			`  ${fn.slug.padEnd(28)} (verify_jwt=${fn.verify_jwt}) ... `,
		);
		const r = bundle.ok ? await deployOne(fn, bundle.files) : bundle;
		console.log(r.ok ? `✓ ${r.message}` : `✗ ${r.message}`);
		results.push({ slug: fn.slug, ...r });
	}

	const failed = results.filter((r) => !r.ok);
	console.log(
		`\n${results.length - failed.length}/${results.length} succeeded`,
	);
	if (failed.length) {
		console.log("\nFailed:");
		for (const f of failed) console.log(`  ${f.slug}: ${f.message}`);
		process.exit(1);
	}
}

main().catch((err) => {
	console.error("fatal:", err);
	process.exit(1);
});
