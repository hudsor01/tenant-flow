/**
 * The owner email gate (66.5-03, D-14).
 *
 * WHAT THIS FILE PROVES BY EXECUTION. Section 1 imports
 * `../_shared/owner-email-gate-decision` (extension-less, as
 * `tier-gate-decision.test.ts` imports its leaf) and runs the real decisions:
 * the email tier is an admitted status (`active`, `trialing`) AND an entitled
 * plan, and the per-owner settings row mutes a category only through that
 * category's own column, so muting lease reminders never mutes late-rent
 * alerts and the reverse.
 *
 * WHAT IT PROVES ONLY STRUCTURALLY. `_shared/owner-email-gate.ts` reads the
 * suppression tables through Deno modules Vitest cannot import, so section 2
 * reads it off disk and pins the layer order (tier, then
 * is_notification_suppressed, then email_suppressions, then
 * notification_settings), that every failed read answers "error" (never
 * "skip", never "send"), that a failed email_suppressions lookup (a GET whose
 * URL carries the owner's address) is logged as a fixed Error, never its raw
 * error, and that `shouldEmailOwner` is `=== "send"` over it.
 * The in-process Deno tests `tests/send-lease-reminders-test.ts` and
 * `tests/send-rent-late-alerts-test.ts` run the whole gate through both drains.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	isEmailEntitled,
	OWNER_EMAIL_CATEGORIES,
	settingsAllowEmail,
} from "../_shared/owner-email-gate-decision";

// A local stand-in for GROWTH_AND_MAX_PLANS: tier-gate.ts reads Deno, so it
// cannot be imported here.
const GROWTH: ReadonlySet<string> = new Set(["growth", "max"]);

describe("isEmailEntitled", () => {
	it("admits an active or trialing owner on an entitled plan", () => {
		expect(isEmailEntitled("active", "growth", GROWTH)).toBe(true);
		expect(isEmailEntitled("trialing", "max", GROWTH)).toBe(true);
	});

	it("refuses a past-due owner even on an entitled plan", () => {
		expect(isEmailEntitled("past_due", "growth", GROWTH)).toBe(false);
	});

	it("refuses an active owner on a plan without the feature", () => {
		expect(isEmailEntitled("active", "starter", GROWTH)).toBe(false);
	});

	it("refuses an owner with no status and no plan", () => {
		expect(isEmailEntitled(null, null, GROWTH)).toBe(false);
	});

	it("admits active and trialing only", () => {
		for (const status of [
			"past_due",
			"unpaid",
			"canceled",
			"paused",
			"incomplete",
			"incomplete_expired",
			"expired",
			"",
		]) {
			expect(isEmailEntitled(status, "growth", GROWTH), status).toBe(false);
		}
	});
});

describe("settingsAllowEmail", () => {
	it("sends on an absent row (the defaults are on)", () => {
		expect(settingsAllowEmail(null, "rent_late")).toBe(true);
		expect(settingsAllowEmail(null, "leases")).toBe(true);
	});

	it("sends when email and the category are both on", () => {
		expect(
			settingsAllowEmail(
				{ email: true, leases: true, rent_late: true },
				"rent_late",
			),
		).toBe(true);
	});

	it("mutes every category when email is off", () => {
		expect(
			settingsAllowEmail(
				{ email: false, leases: true, rent_late: true },
				"leases",
			),
		).toBe(false);
		expect(
			settingsAllowEmail(
				{ email: false, leases: true, rent_late: true },
				"rent_late",
			),
		).toBe(false);
	});

	it("mutes late-rent alerts through rent_late, never through leases", () => {
		expect(
			settingsAllowEmail(
				{ email: true, leases: true, rent_late: false },
				"rent_late",
			),
		).toBe(false);
		expect(
			settingsAllowEmail(
				{ email: true, leases: false, rent_late: true },
				"rent_late",
			),
		).toBe(true);
	});

	it("mutes lease reminders through leases, never through rent_late", () => {
		expect(
			settingsAllowEmail(
				{ email: true, leases: false, rent_late: true },
				"leases",
			),
		).toBe(false);
		expect(
			settingsAllowEmail(
				{ email: true, leases: true, rent_late: false },
				"leases",
			),
		).toBe(true);
	});

	it("mutes maintenance through its own column only", () => {
		const on = { email: true, leases: false, rent_late: false };
		expect(settingsAllowEmail({ ...on, maintenance: true }, "maintenance")).toBe(true);
		expect(settingsAllowEmail({ ...on, maintenance: false }, "maintenance")).toBe(false);
	});

	it("knows the categories, which are also the settings column names", () => {
		expect(OWNER_EMAIL_CATEGORIES).toEqual(["leases", "rent_late", "maintenance", "key_dates", "monthly_summary"]);
	});
});

function readRepoSource(relativePath: string): string {
	return readFileSync(
		fileURLToPath(new URL(relativePath, import.meta.url)),
		"utf8",
	);
}

describe("the decision leaf stays importable from Node", () => {
	const leaf = readRepoSource("../_shared/owner-email-gate-decision.ts");

	it("has no import statement and no Deno global", () => {
		expect(leaf).not.toMatch(/^import/m);
		expect(leaf).not.toMatch(/Deno/);
	});
});

function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

const LAYERS = [
	"isEmailEntitled(",
	'"is_notification_suppressed"',
	'"email_suppressions"',
	'"notification_settings"',
	"settingsAllowEmail(",
] as const;

/**
 * The gate's layer order, or the first violation: each layer appears once and
 * after the one before, and each awaited read is followed by an `if (` error
 * branch that captures and returns "error" before the next layer starts.
 */
function layerOrderViolation(source: string): string | null {
	const positions: number[] = [];
	for (const layer of LAYERS) {
		const first = source.indexOf(layer);
		if (first === -1) return `missing ${layer}`;
		if (source.indexOf(layer, first + 1) !== -1) return `repeated ${layer}`;
		positions.push(first);
	}
	for (let i = 1; i < positions.length; i++) {
		if ((positions[i] ?? 0) <= (positions[i - 1] ?? 0)) {
			return `${LAYERS[i]} before ${LAYERS[i - 1]}`;
		}
	}
	for (let i = 1; i <= 3; i++) {
		const segment = source.slice(positions[i], positions[i + 1]);
		if (
			!/if \((suppressedError|bouncedError|settingsError)\) \{\s*captureWebhookError\([\s\S]*?\);\s*return "error";\s*\}/.test(
				segment,
			)
		) {
			return `no fail-closed error branch after ${LAYERS[i]}`;
		}
	}
	return null;
}

/** Each `captureWebhookError(` call's argument list, delimiter-balanced. */
function captureCalls(source: string): string[] {
	const calls: string[] = [];
	const callee = "captureWebhookError(";
	let at = source.indexOf(callee);
	while (at !== -1) {
		const open = at + callee.length - 1;
		let depth = 0;
		for (let i = open; i < source.length; i += 1) {
			if (source[i] === "(") depth += 1;
			else if (source[i] === ")") {
				depth -= 1;
				if (depth === 0) {
					calls.push(source.slice(open, i + 1));
					break;
				}
			}
		}
		at = source.indexOf(callee, open);
	}
	return calls;
}

/** The email_suppressions lookup's fixed Error, as the gate builds it. */
const BOUNCED_FIXED_ERROR =
	/new Error\(\s*`email_suppressions lookup failed\$\{bouncedError\.code \? ` \(\$\{bouncedError\.code\}\)` : ""\}`,\s*\)/;

/**
 * Null when the email_suppressions lookup's error reaches captureWebhookError
 * only through BOUNCED_FIXED_ERROR (reading its `code` is allowed): the GET's
 * URL carries the owner's address, and a failed request's error can quote it.
 */
function rawBouncedErrorViolation(source: string): string | null {
	const calls = captureCalls(source);
	if (!calls.some((call) => BOUNCED_FIXED_ERROR.test(call))) {
		return "the lookup's failure is not logged as the fixed Error";
	}
	if (calls.some((call) => /\bbouncedError\b(?!\.code\b)/.test(call))) {
		return "the lookup's raw error reaches the log";
	}
	return null;
}

describe("owner-email-gate.ts runs the layers in order and fails closed", () => {
	const gate = stripComments(readRepoSource("../_shared/owner-email-gate.ts"));

	it("logs a failed email_suppressions lookup as a fixed Error, never the raw error", () => {
		expect(rawBouncedErrorViolation(gate)).toBeNull();
	});

	it("catches a planted gate that logs the lookup's raw error", () => {
		const planted = gate.replace(BOUNCED_FIXED_ERROR, "bouncedError");
		expect(planted).not.toBe(gate);
		expect(rawBouncedErrorViolation(planted)).toBe(
			"the lookup's failure is not logged as the fixed Error",
		);
		const alongside = gate.replace(
			"category,\n\t\t\t},\n\t\t);\n\t\treturn \"error\";",
			"category,\n\t\t\t\tcause: bouncedError,\n\t\t\t},\n\t\t);\n\t\treturn \"error\";",
		);
		expect(alongside).not.toBe(gate);
		expect(rawBouncedErrorViolation(alongside)).toBe(
			"the lookup's raw error reaches the log",
		);
	});

	it("checks tier, then is_notification_suppressed, then email_suppressions, then settings", () => {
		expect(layerOrderViolation(gate)).toBeNull();
	});

	it("catches a gate that reads email_suppressions before is_notification_suppressed", () => {
		const suppressedStart = gate.indexOf("const { data: suppressed");
		const bouncedStart = gate.indexOf("const { data: bounced");
		const settingsStart = gate.indexOf("const { data: settings");
		expect(suppressedStart).toBeGreaterThan(-1);
		expect(bouncedStart).toBeGreaterThan(suppressedStart);
		expect(settingsStart).toBeGreaterThan(bouncedStart);
		const reordered =
			gate.slice(0, suppressedStart) +
			gate.slice(bouncedStart, settingsStart) +
			gate.slice(suppressedStart, bouncedStart) +
			gate.slice(settingsStart);
		expect(layerOrderViolation(reordered)).toBe(
			'"email_suppressions" before "is_notification_suppressed"',
		);
	});

	it("catches a read whose error no longer returns", () => {
		const swallowed = gate.replace(
			/(if \(bouncedError\) \{\s*captureWebhookError\([\s\S]*?\);)\s*return "error";/,
			"$1",
		);
		expect(swallowed).not.toBe(gate);
		expect(layerOrderViolation(swallowed)).toBe(
			'no fail-closed error branch after "email_suppressions"',
		);
	});

	it("catches a read whose error is reported as a refusal", () => {
		const asRefusal = gate.replace(
			/(if \(settingsError\) \{\s*captureWebhookError\([\s\S]*?\);)\s*return "error";/,
			'$1\n\t\treturn "skip";',
		);
		expect(asRefusal).not.toBe(gate);
		expect(layerOrderViolation(asRefusal)).toBe(
			'no fail-closed error branch after "notification_settings"',
		);
	});

	it("answers error, never skip or send, for every failed read and an unreadable row", () => {
		expect(gate.match(/return "error";/g)).toHaveLength(4);
		expect(gate).toContain('if (row === undefined) return "error";');
		// The type, the last return and the wrapper: no early "send" anywhere.
		expect(gate.match(/"send"/g)).toHaveLength(3);
		expect(gate).toContain(
			'return settingsAllowEmail(row, category) ? "send" : "skip";',
		);
	});

	it("keeps shouldEmailOwner as the yes/no over the decision", () => {
		expect(gate).toMatch(
			/export async function shouldEmailOwner\([\s\S]*?\): Promise<boolean> \{\s*return \(await ownerEmailDecision\(supabase, owner, category\)\) === "send";\s*\}/,
		);
	});

	it("selects the category's own column with the global email switch", () => {
		expect(gate).toMatch(/\.select\(`email, \$\{category\}`\)/);
	});
});

describe("send-lease-reminders uses the shared gate", () => {
	const drain = stripComments(
		readRepoSource("../send-lease-reminders/index.ts"),
	);

	it("calls shouldEmailOwner with the leases category and keeps no copy", () => {
		expect(drain).toMatch(
			/import \{ shouldEmailOwner \} from "\.\.\/_shared\/owner-email-gate\.ts";/,
		);
		expect(drain.match(/shouldEmailOwner\(supabase, owner, "leases"\)/g)).toHaveLength(1);
		expect(drain).not.toMatch(/async function shouldEmail\b/);
		expect(drain).not.toMatch(/ACTIVE_SUB_STATUSES/);
		expect(drain).not.toMatch(/"is_notification_suppressed"/);
		expect(drain).not.toMatch(/"email_suppressions"/);
	});
});
