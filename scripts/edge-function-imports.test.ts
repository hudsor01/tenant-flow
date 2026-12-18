// @vitest-environment node
/**
 * The Edge Function deploy uploads only files inside supabase/functions.
 *
 * Aikido flagged `scripts/deploy-edge-functions.ts` (AIK_ts_generic_path_traversal,
 * severity 70): its import walk followed any relative or absolute specifier, so a
 * `../../..` import would have been read and uploaded to Supabase as function
 * source. The walk and the containment check now live in edge-function-imports.ts.
 *
 * Each refusal below has a control: the same tree without the escaping import
 * walks cleanly, so the refusal comes from the escape and nothing else. Deleting
 * the containment check from `walkImports` fails the five escape tests;
 * deleting it from `readBundleFile` fails both readBundleFile tests; judging
 * paths without resolving symlinks fails the symlink test; a string-prefix
 * `..` check fails the path-segment test.
 */
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	ImportEscapesRootError,
	readBundleFile,
	walkImports,
} from "./edge-function-imports";

const REPO = process.cwd();
const FUNCTIONS_ROOT = join(REPO, "supabase", "functions");
const DEPLOY = readFileSync(
	join(REPO, "scripts", "deploy-edge-functions.ts"),
	"utf8",
);

let sandbox = "";
let root = "";

/** Writes `body` at `rel` under the sandbox, creating folders. */
function put(rel: string, body: string): string {
	const abs = join(sandbox, rel);
	mkdirSync(dirname(abs), { recursive: true });
	writeFileSync(abs, body);
	return abs;
}

/** A clean function tree: an entry, a sibling, a shared module, a bare import. */
function cleanTree(entryExtra = ""): string {
	put("functions/_shared/cors.ts", 'export const cors = "*";\n');
	put("functions/fn/helper.ts", 'import { cors } from "../_shared/cors.ts";\n');
	return put(
		"functions/fn/index.ts",
		[
			'import { serve } from "npm:hono@4";',
			// Single-quoted, which the walk also follows (and which keeps
			// import-reads-no-env.test.ts from reading it as a script import).
			"import { helper } from './helper';",
			'import { cors } from "../_shared/cors.ts";',
			entryExtra,
		].join("\n"),
	);
}

/** The walk's files as paths relative to the functions root, sorted. */
function relFiles(entry: string): string[] {
	return [...walkImports(entry, root).files]
		.map((abs) => relative(root, abs))
		.sort();
}

/** The error `fn` throws, or null when it returns. */
function thrown(fn: () => unknown): unknown {
	try {
		fn();
		return null;
	} catch (err) {
		return err;
	}
}

beforeEach(() => {
	sandbox = mkdtempSync(join(tmpdir(), "edge-imports-"));
	root = join(sandbox, "functions");
	put("outside/secret.ts", 'export const secret = "not function source";\n');
});

afterEach(() => {
	rmSync(sandbox, { recursive: true, force: true });
});

describe("walkImports collects a function's files", () => {
	it("follows relative imports, appends .ts, skips bare specifiers", () => {
		const entry = cleanTree();
		expect(relFiles(entry)).toEqual([
			"_shared/cors.ts",
			"fn/helper.ts",
			"fn/index.ts",
		]);
	});

	it("reports an import that resolves to nothing instead of bundling it", () => {
		const entry = cleanTree('import { gone } from "./missing.ts";');
		expect(walkImports(entry, root).unresolved).toEqual([
			{ spec: "./missing.ts", importedBy: entry },
		]);
	});
});

describe("walkImports refuses any file outside the functions folder", () => {
	it("refuses a ../ import that climbs out (control: the clean tree walks)", () => {
		expect(thrown(() => walkImports(cleanTree(), root))).toBeNull();

		const entry = cleanTree(
			'import { secret } from "../../outside/secret.ts";',
		);
		const err = thrown(() => walkImports(entry, root));
		expect(err).toBeInstanceOf(ImportEscapesRootError);
		expect(err).toMatchObject({
			path: join(sandbox, "outside", "secret.ts"),
			importedBy: entry,
			message: expect.stringContaining("outside"),
		});
	});

	it("refuses an escape reached through a shared module, two hops in", () => {
		const entry = cleanTree();
		put(
			"functions/_shared/cors.ts",
			'import { secret } from "../../outside/secret";\n',
		);
		const err = thrown(() => walkImports(entry, root));
		expect(err).toBeInstanceOf(ImportEscapesRootError);
		expect(err).toMatchObject({
			importedBy: join(root, "_shared", "cors.ts"),
		});
	});

	it("refuses an absolute import", () => {
		const outside = join(sandbox, "outside", "secret.ts");
		const entry = cleanTree(`import { secret } from "${outside}";`);
		expect(thrown(() => walkImports(entry, root))).toBeInstanceOf(
			ImportEscapesRootError,
		);
	});

	it("refuses a symlink inside the folder that points outside it", () => {
		const entry = cleanTree('import { secret } from "./linked.ts";');
		symlinkSync(
			join(sandbox, "outside", "secret.ts"),
			join(root, "fn", "linked.ts"),
		);
		expect(thrown(() => walkImports(entry, root))).toBeInstanceOf(
			ImportEscapesRootError,
		);
	});

	it("refuses an entry point outside the folder", () => {
		const entry = join(sandbox, "outside", "secret.ts");
		expect(thrown(() => walkImports(entry, root))).toBeInstanceOf(
			ImportEscapesRootError,
		);
	});
});

describe("readBundleFile reads only inside the folder", () => {
	it("reads a file inside and refuses one outside", () => {
		const entry = cleanTree();
		expect(readBundleFile(entry, root).toString("utf8")).toContain("helper");
		expect(
			thrown(() => readBundleFile(join(sandbox, "outside", "secret.ts"), root)),
		).toBeInstanceOf(ImportEscapesRootError);
	});

	it("judges by path segment, not by string prefix", () => {
		cleanTree();
		const sibling = put("functions-evil/x.ts", "export {};\n");
		const dotted = put("functions/..dots.ts", "export const dots = 1;\n");
		expect(thrown(() => readBundleFile(sibling, root))).toBeInstanceOf(
			ImportEscapesRootError,
		);
		expect(
			thrown(() =>
				readBundleFile(join(root, "..", "outside", "secret.ts"), root),
			),
		).toBeInstanceOf(ImportEscapesRootError);
		expect(readBundleFile(dotted, root).toString("utf8")).toContain("dots");
	});
});

/** The deploy script's FUNCTIONS slugs and entry points. */
function deployEntries(): Array<{ slug: string; entrypoint: string }> {
	const start = DEPLOY.indexOf("const FUNCTIONS:");
	const block = DEPLOY.slice(start, DEPLOY.indexOf("];", start));
	return [
		...block.matchAll(/slug: "([\w-]+)",\s*entrypoint: "([\w.-]+)"/g),
	].map((m) => ({ slug: m[1] ?? "", entrypoint: m[2] ?? "" }));
}

describe("the deploy script uses the confined walk", () => {
	it("every deployed function's files resolve inside supabase/functions", () => {
		const entries = deployEntries();
		expect(entries.length).toBeGreaterThan(20);
		for (const { slug, entrypoint } of entries) {
			const walk = walkImports(
				join(FUNCTIONS_ROOT, slug, entrypoint),
				FUNCTIONS_ROOT,
			);
			expect(walk.unresolved, slug).toEqual([]);
			for (const file of walk.files) {
				expect(relative(FUNCTIONS_ROOT, file), slug).not.toMatch(/^\.\.(\/|$)/);
			}
		}
	});

	it("walks and reads only through the guarded module, before any upload", () => {
		expect(DEPLOY).toMatch(
			/import \{[^}]*\bwalkImports\b[^}]*\} from "\.\/edge-function-imports";/,
		);
		expect(DEPLOY).not.toMatch(/\breadFileSync\b/);
		expect(DEPLOY).not.toMatch(/function walkImports\(/);
		expect(DEPLOY).toContain("walkImports(entryAbs, FUNCTIONS_ROOT)");
		expect(DEPLOY).toContain("readBundleFile(abs, FUNCTIONS_ROOT)");
		const main = DEPLOY.slice(DEPLOY.indexOf("async function main("));
		const built = main.indexOf("bundleFor(fn)");
		const stopped = main.indexOf("err instanceof ImportEscapesRootError");
		const uploaded = main.indexOf("deployOne(fn,");
		expect(built).toBeGreaterThan(-1);
		expect(stopped).toBeGreaterThan(built);
		expect(uploaded).toBeGreaterThan(stopped);
	});
});
