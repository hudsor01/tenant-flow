/**
 * `send-rent-late-alerts` source contract (66.5-10, ROLL-02, D-13, D-14, D-24).
 *
 * WHAT THIS FILE PROVES. Properties a read of the source text can establish:
 * the caller is checked with the constant-time shared-secret compare before
 * anything else runs; the delivery flag is read before the claim on the cron
 * path; the run is kept going with EdgeRuntime.waitUntil, and its send
 * deadline plus the send timeout (the drain passes SEND_TIMEOUT_MS, which
 * sendEmail applies only for a caller that sets one) leave room inside the
 * 150 s wall clock; the shared owner email gate's three-way decision is
 * called once with the `rent_late` category, and its "error" answer stamps
 * nothing; every send carries the per-charge idempotency key; error bodies
 * are the generic `errorResponse`; and the drain writes no in-app
 * notification (SQL owns it). It also pins the config.toml block.
 *
 * WHAT IT DOES NOT PROVE. It never runs the function: the function imports
 * `../_shared/*.ts` with Deno extensions and calls `Deno.serve`, so Vitest
 * cannot import it. The behaviour (401, skipped, suppressed, sent, failed,
 * the S9 copy and its escaping) is run in-process by the Deno test
 * `supabase/functions/tests/send-rent-late-alerts-test.ts`, by hand.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readRepoSource(relativePath: string): string {
	return readFileSync(
		fileURLToPath(new URL(relativePath, import.meta.url)),
		"utf8",
	);
}

/** Comments name what the code must not do; assertions run on code only. */
function stripComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/^[ \t]*\/\/.*$/gm, "");
}

const CODE = stripComments(readRepoSource("../send-rent-late-alerts/index.ts"));
const RESEND = stripComments(readRepoSource("../_shared/resend.ts"));
const CONFIG = readRepoSource("../../config.toml");

const FLAG_READ = /\.eq\(\s*"key",\s*"rent_late_delivery_enabled"\s*\)/;
const CLAIM_CALL = /\.rpc\(\s*"claim_rent_late_alerts"/;

/**
 * Null when the caller check comes first, the flag read precedes the claim,
 * and the flag's skip returns before the claim; otherwise the violation.
 */
function orderViolation(code: string): string | null {
	const auth = code.indexOf("timingSafeEqualStr(");
	const flag = code.search(FLAG_READ);
	const claim = code.search(CLAIM_CALL);
	if (auth === -1) return "no constant-time caller check";
	if (flag === -1) return "no rent_late_delivery_enabled read";
	if (claim === -1) return "no claim_rent_late_alerts call";
	if (code.slice(claim + 1).search(CLAIM_CALL) !== -1) {
		return "more than one claim call";
	}
	if (auth > flag || auth > claim) return "caller check after the flag or claim";
	if (flag > claim) return "claim before the flag read";
	const skip = code.indexOf("skipped: true", flag);
	if (skip === -1 || skip > claim) return "no skipped return between flag and claim";
	return null;
}

/**
 * Null when the gate's "error" answer skips the row before any stamp and the
 * suppressed stamp covers every other non-send answer; otherwise the violation.
 */
function errorBranchViolation(code: string): string | null {
	const decision = code.indexOf("ownerEmailDecision(supabase,");
	if (decision === -1) return "no gate decision";
	const after = code.slice(decision);
	const errorBranch = after.search(
		/if \(decision === "error"\) \{\s*continue;\s*\}/,
	);
	const firstStamp = after.indexOf("await stamp(");
	if (errorBranch === -1 || (firstStamp !== -1 && errorBranch > firstStamp)) {
		return "a gate error is not left claimed";
	}
	if (
		!/if \(decision !== "send"\) \{\s*await stamp\(supabase, alert\.charge_id, \{\s*delivery_status: "suppressed",\s*\}\);\s*continue;\s*\}/.test(
			after,
		)
	) {
		return "a non-send answer is not suppressed";
	}
	return null;
}

/** The first `sendEmail({` call's argument list, delimiter-balanced; "" when absent. */
function sendEmailArgs(code: string): string {
	const at = code.indexOf("sendEmail({");
	if (at === -1) return "";
	const open = at + "sendEmail".length;
	let depth = 0;
	for (let i = open; i < code.length; i += 1) {
		if (code[i] === "(") depth += 1;
		else if (code[i] === ")") {
			depth -= 1;
			if (depth === 0) return code.slice(open, i + 1);
		}
	}
	return "";
}

const RESEND_SIGNAL =
	/signal:\s*params\.timeoutMs === undefined\s*\?\s*undefined\s*:\s*AbortSignal\.timeout\(params\.timeoutMs\),/;

/**
 * Null when the drain's send passes SEND_TIMEOUT_MS as sendEmail's timeoutMs,
 * and sendEmail turns a set timeoutMs, and only a set one, into the request's
 * abort signal; otherwise the violation. Both sources come comment-stripped.
 */
function sendTimeoutViolation(drain: string, resend: string): string | null {
	if (!/timeoutMs: SEND_TIMEOUT_MS,/.test(sendEmailArgs(drain))) {
		return "the send does not pass SEND_TIMEOUT_MS";
	}
	if (!/timeoutMs\?: number;/.test(resend)) return "sendEmail takes no timeoutMs";
	if (!RESEND_SIGNAL.test(resend)) {
		return "sendEmail does not abort at the caller's timeoutMs";
	}
	if ((resend.match(/AbortSignal\./g) ?? []).length !== 1) {
		return "sendEmail sets another abort signal";
	}
	return null;
}

/** Each `new Response(` call's argument list, delimiter-balanced. */
function responseBodies(code: string): string[] {
	const bodies: string[] = [];
	let at = code.indexOf("new Response(");
	while (at !== -1) {
		const open = at + "new Response".length;
		let depth = 0;
		for (let i = open; i < code.length; i += 1) {
			if (code[i] === "(") depth += 1;
			else if (code[i] === ")") {
				depth -= 1;
				if (depth === 0) {
					bodies.push(code.slice(open, i + 1));
					break;
				}
			}
		}
		at = code.indexOf("new Response(", open);
	}
	return bodies;
}

/** A `config.toml` block: from its header to the next line-initial `[`. */
function tomlBlock(source: string, header: string): string {
	const at = source.indexOf(`${header}\n`);
	if (at === -1) return "";
	const after = source.slice(at + header.length + 1);
	const next = after.search(/^\[/m);
	return next === -1 ? after : after.slice(0, next);
}

describe("send-rent-late-alerts authenticates, then honours the flag, then claims", () => {
	it("compares the whole header with the constant-time helper and its own secret", () => {
		expect(CODE).toContain(
			'const expected = `Bearer ${env["RENT_LATE_INVOKE_SECRET"]}`;',
		);
		expect(CODE).toContain("if (!timingSafeEqualStr(authHeader, expected)) {");
		expect(CODE.match(/validateEnv\(/g)).toHaveLength(1);
		expect(CODE).toMatch(
			/required: \[\s*"SUPABASE_URL",\s*"SUPABASE_SERVICE_ROLE_KEY",\s*"NEXT_PUBLIC_APP_URL",\s*"RESEND_API_KEY",\s*"RENT_LATE_INVOKE_SECRET",\s*\]/,
		);
		expect(CODE).not.toMatch(/Deno\.env\.get\("(?!DENO_TEST_NO_SERVE)/);
	});

	it("reads the flag before the one claim call on the cron path", () => {
		expect(orderViolation(CODE)).toBeNull();
		expect(CODE).toContain('"rent_late_delivery_enabled"');
		expect(CODE).toContain('flag.value !== "true"');
	});

	it("catches a planted source that claims before reading the flag", () => {
		const claimStart = CODE.indexOf("const { data: claimed");
		const flagStart = CODE.indexOf("const chargeId = await singleChargeId");
		const claimEnd = CODE.indexOf("const rows: unknown[]");
		expect(flagStart).toBeGreaterThan(-1);
		expect(claimStart).toBeGreaterThan(flagStart);
		expect(claimEnd).toBeGreaterThan(claimStart);
		const planted =
			CODE.slice(0, flagStart) +
			CODE.slice(claimStart, claimEnd) +
			CODE.slice(flagStart, claimStart) +
			CODE.slice(claimEnd);
		expect(orderViolation(planted)).toBe("claim before the flag read");
	});

	it("catches a planted source whose flag check no longer returns", () => {
		const planted = CODE.replace("skipped: true", "skipped: false");
		expect(planted).not.toBe(CODE);
		expect(orderViolation(planted)).toBe("no skipped return between flag and claim");
	});

	it("claims the cron path in batches of at most 100 and the seam as the one named charge", () => {
		expect(CODE).toMatch(
			/chargeId === null\s*\?\s*\{ p_limit: limit \}\s*:\s*\{ p_limit: 1, p_charge_id: chargeId \}/,
		);
		expect(CODE).toContain("const CLAIM_BATCH = 100;");
	});
});

describe("a drain run outlives its caller and fits the wall-clock limit", () => {
	/** A `const NAME = <digits, underscores>;` of the function, as a number. */
	function constant(name: string): number {
		const match = new RegExp(`const ${name} = ([\\d_]+);`).exec(CODE);
		expect(match, name).not.toBeNull();
		return Number((match?.[1] ?? "").replaceAll("_", ""));
	}

	it("registers the run with EdgeRuntime.waitUntil before waiting for it, after the secret check", () => {
		const register = CODE.indexOf("keepRunning(run);");
		expect(register).toBeGreaterThan(CODE.indexOf("timingSafeEqualStr("));
		expect(CODE.indexOf("return await run;")).toBeGreaterThan(register);
		expect(CODE).toContain('Reflect.get(globalThis, "EdgeRuntime")');
		expect(CODE).toContain("Reflect.apply(waitUntil, runtime, [run]);");
	});

	it("admits no row to a send past its deadline, which leaves room inside the 150 s limit", () => {
		const budget = constant("DRAIN_BUDGET_MS");
		const deadline = constant("SEND_DEADLINE_MS");
		expect(budget).toBeLessThanOrEqual(deadline);
		// A row admitted just before the deadline still runs its gate reads
		// and its spacing wait (at most SEND_SPACING_MS) before its send, which
		// waits at most the send timeout; its stamp then makes up to three
		// writes, 250 ms and then 500 ms apart. The 15 s of slack is for
		// everything but the send.
		const timeout = constant("SEND_TIMEOUT_MS");
		expect(timeout).toBeGreaterThan(0);
		expect(deadline + timeout + 15_000).toBeLessThanOrEqual(150_000);
		expect(CODE).toContain(
			"if (now() - startedAt >= SEND_DEADLINE_MS) continue;",
		);
	});

	it("bounds the send at SEND_TIMEOUT_MS, which sendEmail applies only for a caller that sets it", () => {
		expect(sendTimeoutViolation(CODE, RESEND)).toBeNull();
	});

	it("catches a planted drain whose send sets no timeout", () => {
		const planted = CODE.replace("timeoutMs: SEND_TIMEOUT_MS,", "");
		expect(planted).not.toBe(CODE);
		expect(sendTimeoutViolation(planted, RESEND)).toBe(
			"the send does not pass SEND_TIMEOUT_MS",
		);
	});

	it("catches a planted sendEmail that aborts every send, so other callers stop waiting for Resend", () => {
		const planted = RESEND.replace(
			RESEND_SIGNAL,
			"signal: AbortSignal.timeout(15_000),",
		);
		expect(planted).not.toBe(RESEND);
		expect(sendTimeoutViolation(CODE, planted)).toBe(
			"sendEmail does not abort at the caller's timeoutMs",
		);
	});

	it("reads sendEmail without its comments, so a commented-out signal fails", () => {
		const raw = readRepoSource("../_shared/resend.ts");
		const planted = raw.replace(
			RESEND_SIGNAL,
			"// signal: params.timeoutMs === undefined ? undefined : AbortSignal.timeout(params.timeoutMs),",
		);
		expect(planted).not.toBe(raw);
		// Read raw, the comment would still satisfy the check.
		expect(sendTimeoutViolation(CODE, planted)).toBeNull();
		expect(sendTimeoutViolation(CODE, stripComments(planted))).toBe(
			"sendEmail does not abort at the caller's timeoutMs",
		);
	});

	it("reports an instance shut down with a run still going, by count", () => {
		expect(CODE).toContain('addEventListener("beforeunload", (event) => {');
		expect(CODE).toContain("if (runsInFlight === 0) return;");
		expect(CODE).toMatch(
			/action: "rent_late_drain_cut_short",\s+runs: runsInFlight,/,
		);
	});
});

describe("send-rent-late-alerts sends through the shared gate, once per charge", () => {
	it("imports the shared gate and calls its decision once with the rent_late category", () => {
		expect(CODE).toMatch(
			/import \{ ownerEmailDecision \} from "\.\.\/_shared\/owner-email-gate\.ts";/,
		);
		expect(CODE.match(/ownerEmailDecision\(/g)).toHaveLength(1);
		expect(CODE).toMatch(/ownerEmailDecision\(supabase, [a-zA-Z]+, "rent_late"\)/);
		expect(CODE).not.toContain("shouldEmailOwner");
		expect(CODE).not.toMatch(/"is_notification_suppressed"|"email_suppressions"|"notification_settings"/);
	});

	it("leaves a row the gate could not decide claimed, and suppresses every other non-send", () => {
		expect(errorBranchViolation(CODE)).toBeNull();
	});

	it("catches a planted drain that stamps a gate error as suppressed", () => {
		const planted = CODE.replace(
			/if \(decision === "error"\) \{\s*continue;\s*\}/,
			"",
		);
		expect(planted).not.toBe(CODE);
		expect(errorBranchViolation(planted)).toBe("a gate error is not left claimed");
	});

	it("keys every send on the charge and tags it rent_late", () => {
		expect(CODE).toContain("idempotencyKey: `rent-late-${alert.charge_id}`,");
		expect(CODE).toContain('tags: [{ name: "type", value: "rent_late" }],');
		expect(CODE.match(/sendEmail\(/g)).toHaveLength(1);
	});

	it("stamps only rows this run still holds", () => {
		expect(CODE).toMatch(
			/\.from\("rent_late_alerts"\)\s*\.update\(payload\)\s*\.eq\("charge_id", chargeId\)\s*\.eq\("delivery_status", "claimed"\)/,
		);
		expect(CODE.match(/\.from\("rent_late_alerts"\)/g)).toHaveLength(1);
	});

	it("deep-links the CTA to the lease ledger", () => {
		expect(CODE).toContain("`${appUrl}/leases/${alert.lease_id}?tab=ledger`");
	});
});

describe("send-rent-late-alerts leaks nothing and writes no in-app notification", () => {
	it("writes no notification and shows no toast", () => {
		expect(CODE).not.toContain("create_notification");
		expect(CODE).not.toMatch(/"notifications"/);
		expect(CODE).not.toMatch(/\btoast\b/);
	});

	it("answers errors with errorResponse and never puts an error message in a body", () => {
		expect(CODE).toContain("errorResponse(req, 500, claimError,");
		expect(CODE).toContain("errorResponse(req, 500, err,");
		const bodies = responseBodies(CODE);
		expect(bodies.length).toBeGreaterThanOrEqual(3);
		for (const body of bodies) {
			expect(body).not.toMatch(/\.message|\berr\b|rowErr|claimError/);
		}
		expect(CODE).not.toMatch(/err\.message/);
	});

	it("catches a planted body that echoes an error message", () => {
		const planted = CODE.replace(
			'JSON.stringify({ error: "unauthorized" })',
			"JSON.stringify({ error: err.message })",
		);
		expect(planted).not.toBe(CODE);
		expect(
			responseBodies(planted).some((body) => /\.message/.test(body)),
		).toBe(true);
	});

	it("contains none of the banned rent phrases", () => {
		const source = readRepoSource("../send-rent-late-alerts/index.ts").toLowerCase();
		for (const phrase of [
			"unpaid rent",
			"paid rent",
			"pay rent",
			"collect rent",
			"record rent",
		]) {
			expect(source).not.toContain(phrase);
		}
	});
});

describe("config.toml declares the drain like the other machine-invoked functions", () => {
	it("has verify_jwt = false and the shared import map", () => {
		const block = tomlBlock(CONFIG, "[functions.send-rent-late-alerts]");
		expect(block).toMatch(/^verify_jwt = false$/m);
		expect(block).toContain('import_map = "./functions/deno.json"');
	});
});
