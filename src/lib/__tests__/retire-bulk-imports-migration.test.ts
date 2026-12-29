/**
 * `*_retire_bulk_imports.sql`: the cleanup queue and account deletion name the
 * same buckets, and nobody can write to the retired one. storage-cleanup.test.ts
 * holds the Edge Function to the same list.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
const NAME = "_retire_bulk_imports";

function read(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8");
}

/** The quoted names in the first match of `pattern`, sorted. */
function names(text: string, pattern: RegExp): string[] {
	return [...(pattern.exec(text)?.[1] ?? "").matchAll(/['"]([a-z-]+)['"]/g)]
		.map((match) => match[1] ?? "")
		.sort();
}
const queued = (text: string) =>
	names(text, /check \(bucket_id in \(([^)]*)\)/);
const purged = (text: string) => names(text, /o\.bucket_id in \(([^)]*)\)/);

const sql = read(DIR, `${NAME}.sql`);
const rollback = read(join(DIR, "rollbacks"), `${NAME}.rollback.sql`);

describe("retiring the bulk-imports bucket", () => {
	it("names the same five buckets in the queue and account deletion", () => {
		expect(queued(sql)).toHaveLength(5);
		expect(purged(sql)).toEqual(queued(sql));
	});

	it("drops every policy the rollback restores", () => {
		const policies = [...rollback.matchAll(/create policy ("[^"]+")/g)].map(
			([, name]) => name,
		);
		expect(policies).toHaveLength(3);
		for (const name of policies) {
			expect(sql).toContain(
				`drop policy if exists ${name} on storage.objects;`,
			);
		}
		expect(sql).not.toContain("create policy");
		expect(queued(rollback)).toContain("bulk-imports");
		expect(purged(rollback)).toContain("bulk-imports");
	});
});
