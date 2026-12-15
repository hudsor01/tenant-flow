/**
 * The files an Edge Function deploy uploads, confined to supabase/functions.
 *
 * `scripts/deploy-edge-functions.ts` uploads every file an entry point reaches
 * through relative imports. Before this module, the walk followed any relative
 * or absolute specifier to wherever it resolved, so an import such as
 * `../../../.env.local` or `/etc/hosts` would have been read and sent to
 * Supabase as function source. Every path the walk reaches, and every path the
 * upload reads, must now resolve (symlinks included) inside the functions
 * folder, or the deploy stops before any upload.
 *
 * Kept free of environment reads and top-level side effects so the unit suite
 * can import it: `edge-function-imports.test.ts` exercises the walk and the
 * containment check, including a planted escape.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";

/** Raised when a path an Edge Function bundle would include lies outside the functions folder. */
export class ImportEscapesRootError extends Error {
	readonly path: string;
	readonly root: string;
	readonly importedBy: string | null;

	constructor(path: string, root: string, importedBy: string | null) {
		super(
			importedBy === null
				? `refusing to bundle ${path}: it is outside ${root}`
				: `refusing to bundle ${path} (imported by ${importedBy}): it is outside ${root}`,
		);
		this.name = "ImportEscapesRootError";
		this.path = path;
		this.root = root;
		this.importedBy = importedBy;
	}
}

/**
 * `p` with every symlink resolved. For a path that does not exist, its
 * nearest existing ancestor is resolved and the missing tail appended, so a
 * missing file is compared in the same spelling as its real folder.
 */
function realPath(p: string): string {
	const abs = resolve(p);
	if (existsSync(abs)) return realpathSync(abs);
	const parent = dirname(abs);
	return parent === abs ? abs : join(realPath(parent), basename(abs));
}

/**
 * Whether `candidate` is `root` itself or lies below it, after both are
 * resolved through any symlinks.
 */
function isInsideRoot(candidate: string, root: string): boolean {
	const rel = relative(realPath(root), realPath(candidate));
	return (
		rel === "" ||
		(rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
	);
}

/** Throws ImportEscapesRootError unless `candidate` lies inside `root`. */
function assertInsideRoot(
	candidate: string,
	root: string,
	importedBy: string | null = null,
): void {
	if (!isInsideRoot(candidate, root)) {
		throw new ImportEscapesRootError(candidate, root, importedBy);
	}
}

/** Reads a file for upload, refusing any path outside `root`. */
export function readBundleFile(abs: string, root: string) {
	assertInsideRoot(abs, root);
	return readFileSync(abs);
}

/** The files one entry point reaches, and the relative imports that resolved to nothing. */
export type ImportWalk = {
	files: Set<string>;
	unresolved: Array<{ spec: string; importedBy: string }>;
};

/**
 * Walks relative imports from one entry file and returns every absolute path
 * reached, the entry included. Bare specifiers are not followed (they resolve
 * through deno.json at runtime). Throws ImportEscapesRootError the moment the
 * entry or any import resolves outside `root`, before that file is read.
 */
export function walkImports(entryAbs: string, root: string): ImportWalk {
	const files = new Set<string>();
	const unresolved: ImportWalk["unresolved"] = [];
	const stack: Array<{ path: string; importedBy: string | null }> = [
		{ path: entryAbs, importedBy: null },
	];
	const importRe = /from\s+["']([^"']+)["']/g;

	while (stack.length) {
		const next = stack.pop();
		if (!next || files.has(next.path)) continue;
		assertInsideRoot(next.path, root, next.importedBy);
		files.add(next.path);
		const src = readFileSync(next.path, "utf8");
		const here = dirname(next.path);
		for (const match of src.matchAll(importRe)) {
			const spec = match[1];
			if (!spec) continue;
			if (!spec.startsWith(".") && !spec.startsWith("/")) continue;
			const resolved = resolve(here, spec);
			if (existsSync(resolved)) {
				stack.push({ path: resolved, importedBy: next.path });
			} else if (existsSync(`${resolved}.ts`)) {
				// Some imports omit the .ts extension; Edge Function source is always .ts.
				stack.push({ path: `${resolved}.ts`, importedBy: next.path });
			} else {
				unresolved.push({ spec, importedBy: next.path });
			}
		}
	}
	return { files, unresolved };
}
