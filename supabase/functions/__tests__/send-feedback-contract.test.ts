/**
 * `send-feedback` contract (pre-campaign fix list P0-5).
 *
 * WHAT THIS FILE PROVES. Two things:
 *   - by running it: `parseFeedbackRequest` (`_shared/feedback-payload.ts`, a
 *     dependency-free leaf) accepts and refuses what the form's schema and the
 *     table's CHECKs do, trims, and reads nothing but the four answer fields;
 *   - by reading the function's source text: the caller comes from the Bearer
 *     token and the owner id only ever from that user; a refused token is
 *     answered with its 401 and a refused body with a 400 before anything is
 *     counted or written; the per-owner limiter is awaited and its refusal
 *     returned as it is; the insert comes before the email and is the only
 *     thing that can fail the request after the limiter; every value from
 *     the owner or their account passes through escapeHtml on its way into
 *     the email; no response body or log call carries an error message, an
 *     answer, a name or an address. It also pins the config.toml block and
 *     the deploy entry.
 *
 * WHAT IT DOES NOT PROVE. It never runs the function: the function imports
 * `../_shared/*.ts` with Deno extensions and calls `Deno.serve`, so Vitest
 * cannot import it. The behaviour (405, 401, 400, 429, the saved row, the
 * email's content and escaping, success after a failed email) is run
 * in-process by the Deno test `supabase/functions/tests/send-feedback-test.ts`,
 * by hand.
 */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	FEEDBACK_ANSWER_MAX,
	feedbackSubmissionSchema,
} from "#lib/validation/feedback";
import { parseFeedbackRequest } from "../_shared/feedback-payload";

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

const RAW = readRepoSource("../send-feedback/index.ts");
const CODE = stripComments(RAW);
const LEAF = stripComments(readRepoSource("../_shared/feedback-payload.ts"));
const CONFIG = readRepoSource("../../config.toml");
const DEPLOY = readRepoSource("../../../scripts/deploy-edge-functions.ts");

/** The request handler's body, where the order of the steps is decided. */
function handlerOf(code: string): string {
	const at = code.indexOf("export async function handleRequest(");
	return at === -1 ? "" : code.slice(at);
}

/** A named helper's body: from its declaration to the next top-level declaration. */
function functionBody(code: string, name: string): string {
	const at = code.search(new RegExp(`\\n(?:async )?function ${name}\\(`));
	if (at === -1) return "";
	const rest = code.slice(at + 1);
	const next = rest
		.slice(1)
		.search(/\n(?:export )?(?:async )?function |\nconst |\ninterface /);
	return next === -1 ? rest : rest.slice(0, next + 1);
}

/** Each `<callee>` call's argument list, delimiter-balanced. */
function callArgs(code: string, callee: string): string[] {
	const calls: string[] = [];
	let at = code.indexOf(callee);
	while (at !== -1) {
		const open = at + callee.length - 1;
		let depth = 0;
		for (let i = open; i < code.length; i += 1) {
			if (code[i] === "(") depth += 1;
			else if (code[i] === ")") {
				depth -= 1;
				if (depth === 0) {
					calls.push(code.slice(open, i + 1));
					break;
				}
			}
		}
		at = code.indexOf(callee, open);
	}
	return calls;
}

/** `code` with every `<callee>(...)` call cut out, arguments and all. */
function withoutCalls(code: string, callee: string): string {
	let rest = code;
	for (const args of callArgs(code, callee)) {
		rest = rest.replace(`${callee.slice(0, -1)}${args}`, "");
	}
	return rest;
}

/** The handler steps, in the order they must run. */
const STEPS: ReadonlyArray<readonly [string, RegExp]> = [
	["handleCorsOptions", /handleCorsOptions\(req\)/],
	["validateEnv", /validateEnv\(\{/],
	["validateBearerAuth", /validateBearerAuth\(req, supabase\)/],
	["body read", /await req\.json\(\)/],
	["parseFeedbackRequest", /parseFeedbackRequest\(raw\)/],
	["rateLimit", /await rateLimit\(req, \{/],
	["owner_feedback insert", /\.from\("owner_feedback"\)\s*\.insert\(/],
	["notifySupport", /await notifySupport\(/],
	["success response", /JSON\.stringify\(\{ success: true \}\)/],
];

/** Null when every step is present once, in order; otherwise the violation. */
function orderViolation(code: string): string | null {
	const handler = handlerOf(code);
	if (handler === "") return "no handleRequest";
	let last = -1;
	let lastName = "";
	for (const [name, pattern] of STEPS) {
		const hits = [...handler.matchAll(new RegExp(pattern.source, "g"))];
		if (hits.length === 0) return `no ${name}`;
		if (hits.length > 1) return `more than one ${name}`;
		const at = hits[0]?.index ?? -1;
		if (at < last) return `${name} before ${lastName}`;
		last = at;
		lastName = name;
	}
	return null;
}

/** The values the email is built from, which the owner or their account wrote. */
const OWNER_VALUES =
	/params\.(?:ownerEmail|ownerName|plan|status|signedUp|adminUrl)|input\.(?:liked|disliked|wanted|rating)|\bvalue\b/;

/**
 * The first owner value the email builder (or `answerHtml`) uses outside an
 * escapeHtml call, or null. A value read only to choose a branch (`x ? a : b`,
 * `x === null`) is no use of it.
 */
function unescapedOwnerValue(code: string): string | null {
	for (const name of ["buildFeedbackEmail", "answerHtml"]) {
		const body = functionBody(code, name);
		if (body === "") return `no ${name}`;
		const rest = withoutCalls(
			withoutCalls(body, "escapeHtml("),
			"answerHtml(",
		)
			// The declaration's own parameter list and the destructuring.
			.replace(/^function \w+\([\s\S]*?\): string \{/, "")
			.replace("const { input } = params;", "")
			// A value read only as a condition.
			.replace(/(?:params\.\w+|input\.\w+|\bvalue)\s*(?:===|!==) null/g, "")
			.replace(/params\.\w+\s*\?(?!\?)/g, "?");
		const hit = OWNER_VALUES.exec(rest);
		if (hit) return `${name}: ${hit[0]} outside escapeHtml`;
	}
	return null;
}

/** Every log, console or Sentry call's arguments: the places PII must never reach. */
function logCalls(code: string): string[] {
	return [
		"logEvent(",
		"captureWebhookError(",
		"errorResponse(",
		"console.log(",
		"console.warn(",
		"console.error(",
	].flatMap((callee) => callArgs(code, callee));
}

/**
 * What must not reach a log call: an answer, a name, an address, or a raw
 * database error (a failed insert's details can quote the row). Reading an
 * error's `code`, or testing whether there was one, is allowed.
 */
const PII_IN_LOG =
	/\binput\b|\.liked|\.disliked|\.wanted|address|ownerEmail|ownerName|tokenEmail|fullName|full_name|\.email\b|insertError(?!\.code\b|\s*\?)|\berror\b(?!\.code\b)/;

/** A `config.toml` block: from its header to the next line-initial `[`. */
function tomlBlock(source: string, header: string): string {
	const at = source.indexOf(`${header}\n`);
	if (at === -1) return "";
	const after = source.slice(at + header.length + 1);
	const next = after.search(/^\[/m);
	return next === -1 ? after : after.slice(0, next);
}

describe("parseFeedbackRequest: what a feedback request may carry", () => {
	const answer = (length: number) => "x".repeat(length);

	it("refuses a body that is not an object, or that answers nothing", () => {
		for (const body of [
			null,
			undefined,
			"liked",
			7,
			[],
			[{ liked: "x" }],
			{},
			{ liked: "", disliked: "  \n\t ", wanted: null, rating: null },
			{ comment: "not one of the four fields" },
		]) {
			expect(parseFeedbackRequest(body), JSON.stringify(body)).toBeNull();
		}
	});

	it("refuses an answer that is not a string or is over 2000 characters", () => {
		expect(parseFeedbackRequest({ liked: 7 })).toBeNull();
		expect(parseFeedbackRequest({ disliked: ["a"] })).toBeNull();
		expect(parseFeedbackRequest({ wanted: { text: "a" } })).toBeNull();
		expect(parseFeedbackRequest({ liked: "fine", wanted: true })).toBeNull();
		expect(parseFeedbackRequest({ liked: answer(2001) })).toBeNull();
		expect(parseFeedbackRequest({ liked: answer(2000) })?.liked).toHaveLength(
			2000,
		);
		// The cap is on the trimmed answer.
		expect(
			parseFeedbackRequest({ liked: `  ${answer(2000)}\n` })?.liked,
		).toHaveLength(2000);
	});

	it("refuses a rating that is not a whole number from 1 to 5", () => {
		for (const rating of [0, 6, -1, 2.5, "4", true, Number.NaN, [3]]) {
			expect(
				parseFeedbackRequest({ liked: "fine", rating }),
				String(rating),
			).toBeNull();
		}
		for (const rating of [1, 2, 3, 4, 5]) {
			expect(parseFeedbackRequest({ rating })).toEqual({
				liked: null,
				disliked: null,
				wanted: null,
				rating,
			});
		}
	});

	it("trims each answer, stores a blank one as null, and keeps the rating optional", () => {
		expect(
			parseFeedbackRequest({
				liked: "  The rent roll.  ",
				disliked: "",
				wanted: "\tBulk edits\n",
			}),
		).toEqual({
			liked: "The rent roll.",
			disliked: null,
			wanted: "Bulk edits",
			rating: null,
		});
	});

	it("reads only the four answer fields, so no identity can come from the body", () => {
		const parsed = parseFeedbackRequest({
			liked: "fine",
			owner_user_id: "00000000-0000-4000-8000-000000000001",
			user_id: "00000000-0000-4000-8000-000000000001",
			email: "someone.else@example.com",
		});
		expect(parsed).toEqual({
			liked: "fine",
			disliked: null,
			wanted: null,
			rating: null,
		});
		const read = [...LEAF.matchAll(/fields\["(\w+)"\]/g)].map((m) => m[1]);
		expect(read.sort()).toEqual(["disliked", "liked", "rating", "wanted"]);
		// The leaf stays importable from Node: no import, no Deno.
		expect(LEAF).not.toMatch(/^\s*import\s/m);
		expect(LEAF).not.toMatch(/\bDeno\b/);
	});

	it("agrees with the form's schema and the table's CHECKs on every bound", () => {
		expect(FEEDBACK_ANSWER_MAX).toBe(2000);
		expect(LEAF).toContain("const FEEDBACK_ANSWER_MAX = 2000;");
		// Built first and passed as a variable: Vite rewrites a literal inside
		// `new URL(…, import.meta.url)` as a static asset import.
		const fromHere = "../../migrations";
		const migrations = fileURLToPath(new URL(fromHere, import.meta.url));
		const migration = readFileSync(
			`${migrations}/${readdirSync(migrations).find((file) => /^\d{14}_owner_feedback\.sql$/.test(file))}`,
			"utf8",
		);
		for (const column of ["liked", "disliked", "wanted"]) {
			expect(migration).toContain(
				`check (char_length(${column}) <= ${FEEDBACK_ANSWER_MAX})`,
			);
		}
		expect(migration).toContain("check (rating between 1 and 5)");

		const cases: unknown[] = [
			{ liked: "", disliked: "", wanted: "", rating: null },
			{ liked: " ", disliked: "", wanted: "", rating: null },
			{ liked: "a", disliked: "", wanted: "", rating: null },
			{ liked: "", disliked: "", wanted: "", rating: 1 },
			{ liked: "", disliked: "", wanted: "", rating: 5 },
			{ liked: "", disliked: "", wanted: "", rating: 0 },
			{ liked: "", disliked: "", wanted: "", rating: 6 },
			{ liked: "", disliked: "", wanted: "", rating: 2.5 },
			{ liked: answer(2000), disliked: "", wanted: "", rating: null },
			{ liked: answer(2001), disliked: "", wanted: "", rating: null },
			{ liked: "", disliked: answer(2001), wanted: "b", rating: 3 },
			{ liked: "", disliked: "", wanted: ` ${answer(2000)} `, rating: null },
		];
		for (const body of cases) {
			const form = feedbackSubmissionSchema.safeParse(body);
			const server = parseFeedbackRequest(body);
			expect(server !== null, JSON.stringify(body).slice(0, 80)).toBe(
				form.success,
			);
			// What the form sends is what the function accepts unchanged.
			if (form.success) {
				expect(parseFeedbackRequest(form.data)).toEqual({
					liked: form.data.liked || null,
					disliked: form.data.disliked || null,
					wanted: form.data.wanted || null,
					rating: form.data.rating,
				});
			}
		}
	});
});

describe("send-feedback runs its steps in order", () => {
	it("answers the preflight, validates env, authenticates, reads and checks the body, limits, saves, emails, answers", () => {
		expect(orderViolation(CODE)).toBeNull();
	});

	it("answers anything but POST with 405 before it reads env or the token", () => {
		const handler = handlerOf(CODE);
		const method = handler.indexOf('if (req.method !== "POST")');
		expect(method).toBeGreaterThan(-1);
		expect(method).toBeLessThan(handler.indexOf("validateEnv("));
		expect(handler.slice(method, handler.indexOf("try {"))).toContain(
			"status: 405",
		);
	});

	it("validates env once, with the full list", () => {
		expect(CODE.match(/validateEnv\(/g)).toHaveLength(1);
		const args = callArgs(CODE, "validateEnv(")[0] ?? "";
		for (const name of [
			"SUPABASE_URL",
			"SUPABASE_SERVICE_ROLE_KEY",
			"NEXT_PUBLIC_APP_URL",
			"RESEND_API_KEY",
		]) {
			expect(args).toContain(`"${name}"`);
		}
		// Every other env read is a _shared module's own, or the serve switch.
		expect(CODE.match(/Deno\.env\.get\("(\w+)"\)/g)).toEqual([
			'Deno.env.get("DENO_TEST_NO_SERVE")',
		]);
	});
});

describe("send-feedback takes the caller from the token only", () => {
	const handler = handlerOf(CODE);

	it("answers a missing or refused token with the 401 validateBearerAuth returns", () => {
		expect(handler).toMatch(
			/const auth = await validateBearerAuth\(req, supabase\);\s*if \("error" in auth\) \{\s*return new Response\(JSON\.stringify\(\{ error: auth\.error \}\), \{\s*status: auth\.status,/,
		);
		expect(handler).toContain("const { user } = auth;");
	});

	it("writes the row against the token's user, and never an id from the body", () => {
		const insert = callArgs(handler, ".insert(")[0] ?? "";
		expect(insert).toContain("owner_user_id: user.id,");
		expect(insert.match(/owner_user_id/g)).toHaveLength(1);
		// The raw body goes to the parser and nowhere else.
		expect(CODE.match(/\braw\b/g)).toEqual(["raw", "raw"]);
		expect(handler).toContain(
			"const raw: unknown = await req.json().catch(() => null);",
		);
		expect(handler).toContain("const input = parseFeedbackRequest(raw);");
		// Every id the handler uses is the token user's.
		expect(handler).not.toMatch(/input\.(?:user|owner|id|email)/);
	});

	it("scopes its one read to the token's user", () => {
		const loader = functionBody(CODE, "loadFeedbackOwner");
		expect(loader).toMatch(
			/\.from\("users"\)\s*\.select\([^)]*\)\s*\.eq\("id", userId\)\s*\.maybeSingle\(\)/,
		);
		expect(CODE.match(/\.from\("/g)).toHaveLength(2);
		expect(handler).toMatch(/await notifySupport\(\s*supabase,\s*user\.id,/);
	});

	it("answers an invalid body with 400 invalid_request before the limiter or the insert", () => {
		expect(handler).toContain("if (!input) return invalidRequest(req);");
		const refusal = functionBody(CODE, "invalidRequest");
		expect(refusal).toContain("status: 400");
		expect(refusal).toContain(
			'JSON.stringify({ error: "An error occurred", code: "invalid_request" })',
		);
		expect(handler.indexOf("return invalidRequest(req)")).toBeLessThan(
			handler.indexOf("rateLimit("),
		);
	});
});

describe("send-feedback limits each owner, failing closed", () => {
	const handler = handlerOf(CODE);

	it("counts 5 an hour per owner, by the token's user id", () => {
		const args = callArgs(handler, "rateLimit(")[0] ?? "";
		expect(args.replace(/\s+/g, " ")).toBe(
			'(req, { maxRequests: 5, windowMs: 3_600_000, prefix: "owner-feedback", identifier: user.id, })',
		);
	});

	it("returns the limiter's refusal as it is, with no catch and no fallback around it", () => {
		expect(handler).toMatch(
			/const limited = await rateLimit\(req, \{[^}]*\}\);\s*if \(limited\) return limited;/,
		);
		// Nothing swallows a limiter that throws or cannot answer: the shared
		// limiter denies on every error, and the handler adds no branch.
		expect(handler).not.toMatch(/rateLimit\([^;]*\)\s*\.catch\(/);
		expect(CODE).not.toMatch(/Promise\.race|setTimeout|AbortController/);
		expect(CODE.match(/rateLimit\(/g)).toHaveLength(1);
		expect(handler.indexOf("if (limited) return limited;")).toBeLessThan(
			handler.indexOf('.from("owner_feedback")'),
		);
	});
});

describe("send-feedback succeeds once the row is saved", () => {
	const handler = handlerOf(CODE);
	const notify = functionBody(CODE, "notifySupport");

	it("fails the request when the insert fails, with a fixed Error and the generic body", () => {
		expect(handler).toMatch(
			/if \(insertError \|\| !isRecord\(saved\) \|\| typeof saved\.id !== "string"\) \{\s*return errorResponse\(\s*req,\s*500,\s*new Error\(/,
		);
	});

	it("sends the email only from notifySupport, which returns nothing and never throws", () => {
		expect(CODE.match(/sendEmail\(/g)).toHaveLength(1);
		expect(notify).toContain("sendEmail(");
		expect(notify).toMatch(/\): Promise<void> \{\s*try \{/);
		expect(notify).toMatch(/\} catch \(err\) \{[\s\S]*\}\s*\}\s*$/);
		expect(notify).not.toMatch(/\bthrow\b/);
		expect(notify).not.toMatch(/new Response\(|errorResponse\(/);
		// A failed send is captured, with ids only.
		expect(notify).toMatch(
			/if \(!result\.success\) \{\s*captureWebhookError\(new Error\("owner feedback email failed"\), \{/,
		);
	});

	it("answers success after the email step whatever that step did", () => {
		const after = handler.slice(handler.indexOf("await notifySupport("));
		const untilCatch = after.slice(0, after.indexOf("} catch (err) {"));
		// Between the email step and the handler's catch: the log line and the
		// 200, no branch on the email's outcome.
		expect(untilCatch).not.toMatch(/\bif \(|\? |errorResponse\(|status: (?!200)/);
		expect(untilCatch).toContain("JSON.stringify({ success: true })");
		expect(untilCatch).toContain("status: 200");
		expect(handler).not.toMatch(/(?:const|let) \w+ = await notifySupport\(/);
	});

	it("emails the support inbox, with the owner in the subject and as Reply-To", () => {
		expect(CODE).toContain("const FEEDBACK_INBOX = SUPPORT_EMAIL;");
		expect(readRepoSource("../_shared/email-layout.ts")).toContain(
			'export const SUPPORT_EMAIL = "support@tenantflow.app";',
		);
		const send = callArgs(notify, "sendEmail(")[0] ?? "";
		expect(send).toContain("to: [FEEDBACK_INBOX],");
		expect(send).toContain("subject: `Feedback from ${address}`,");
		expect(send).toContain(
			"...(SINGLE_EMAIL_RE.test(address) ? { replyTo: address } : {}),",
		);
		expect(send).toContain("idempotencyKey: `owner-feedback-${feedbackId}`,");
		// The subject's address is folded to one line first.
		expect(notify).toMatch(/const address = oneLine\(/);
		// From is the shared sender: this function sets none.
		expect(send).not.toMatch(/\bfrom:/);
	});
});

describe("send-feedback escapes what the owner wrote", () => {
	it("passes every owner value through escapeHtml on its way into the email", () => {
		expect(unescapedOwnerValue(CODE)).toBeNull();
	});

	it("catches a planted raw answer, plan or name", () => {
		const plant = (from: string, to: string) => {
			expect(CODE).toContain(from);
			return CODE.replace(from, to);
		};
		expect(
			unescapedOwnerValue(
				plant("${answerHtml(input.liked)}", "${input.liked}"),
			),
		).toBe("buildFeedbackEmail: input.liked outside escapeHtml");
		expect(
			unescapedOwnerValue(
				plant('escapeHtml(params.plan ?? "No plan")', 'params.plan ?? "No plan"'),
			),
		).toBe("buildFeedbackEmail: params.plan outside escapeHtml");
		expect(
			unescapedOwnerValue(
				plant("escapeHtml(params.ownerName)", "params.ownerName"),
			),
		).toBe("buildFeedbackEmail: params.ownerName outside escapeHtml");
		expect(
			unescapedOwnerValue(
				plant(
					'return escapeHtml(value).replace(/\\r?\\n/g, "<br>");',
					'return value.replace(/\\r?\\n/g, "<br>");',
				),
			),
		).toBe("answerHtml: value outside escapeHtml");
	});

	it("builds the email's html in one place, from the escaped pieces", () => {
		expect(CODE.match(/wrapEmailLayout\(/g)).toHaveLength(1);
		expect(functionBody(CODE, "buildFeedbackEmail")).toContain(
			"wrapEmailLayout(body,",
		);
		expect(CODE).toMatch(/import \{ escapeHtml \} from "\.\.\/_shared\/escape-html\.ts";/);
	});
});

describe("send-feedback leaks nothing", () => {
	it("puts no error message in a response body", () => {
		for (const body of callArgs(CODE, "new Response(")) {
			expect(body).not.toMatch(/\.message|String\(err|\berr\b/);
		}
		// The handler's own catch answers through errorResponse (generic body).
		expect(handlerOf(CODE)).toMatch(
			/\} catch \(err\) \{\s*return errorResponse\(req, 500, err, \{ action: "send-feedback" \}\);/,
		);
	});

	it("logs ids only: no answer, name, address or raw database error", () => {
		const calls = logCalls(CODE);
		expect(calls.length).toBeGreaterThanOrEqual(6);
		for (const call of calls) {
			// The handler's last-resort catch passes its own `err`, which no
			// branch above builds from the owner's values.
			if (call === '(req, 500, err, { action: "send-feedback" })') continue;
			expect(call, call).not.toMatch(PII_IN_LOG);
		}
	});

	it("catches a planted answer or raw insert error in a log call", () => {
		const leak = (code: string) =>
			logCalls(code).some(
				(call) =>
					call !== '(req, 500, err, { action: "send-feedback" })' &&
					PII_IN_LOG.test(call),
			);
		expect(leak(CODE)).toBe(false);
		expect(
			leak(
				CODE.replace(
					"feedback_id: feedbackId,\n\t\t\tuser_id: user.id,\n\t\t});",
					"feedback_id: feedbackId,\n\t\t\tliked: input.liked,\n\t\t});",
				),
			),
		).toBe(true);
		expect(
			leak(CODE.replace(/new Error\(\s*insertError\s*\?[\s\S]*?"owner_feedback insert returned no id",\s*\),/, "insertError,")),
		).toBe(true);
	});
});

describe("send-feedback is wired like every owner-called function", () => {
	it("imports its helpers relatively, with .ts extensions the deploy script follows", () => {
		const imports = [...RAW.matchAll(/^import [\s\S]*?from "([^"]+)";$/gm)].map(
			(m) => m[1] ?? "",
		);
		expect(imports.length).toBeGreaterThan(8);
		for (const specifier of imports) {
			if (specifier === "@supabase/supabase-js") continue;
			expect(specifier).toMatch(/^\.\.\/_shared\/[\w-]+\.ts$/);
		}
		const denoJson = readRepoSource("../deno.json");
		expect(denoJson).toContain('"@supabase/supabase-js"');
	});

	it("answers the CORS preflight first and builds every header from the request", () => {
		const handler = handlerOf(CODE);
		expect(handler).toMatch(
			/\{\s*const optionsResponse = handleCorsOptions\(req\);\s*if \(optionsResponse\) return optionsResponse;/,
		);
		for (const body of callArgs(CODE, "new Response(")) {
			expect(body).toMatch(/getJsonHeaders\(req\)|getCorsHeaders\(req\)/);
		}
	});

	it("is registered in config.toml with verify_jwt off and the import map", () => {
		const block = tomlBlock(CONFIG, "[functions.send-feedback]");
		expect(block).toContain("verify_jwt = false\n");
		expect(block).toContain('import_map = "./functions/deno.json"\n');
	});

	it("is in the deploy script's list, with verify_jwt false", () => {
		expect(DEPLOY).toContain(
			'{ slug: "send-feedback", entrypoint: "index.ts", verify_jwt: false },',
		);
	});
});
