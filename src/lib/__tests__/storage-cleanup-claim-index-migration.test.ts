/**
 * Migration M19 of phase 66.4 (`*_storage_cleanup_claim_index.sql`, review
 * cycle 25), read as text. M16 changed the claim's order to attempts, then
 * last_attempt_at (never claimed first), then id, over unparked rows; the
 * queue's index was still M11's (attempts, id) over every row. M19 replaces
 * it with a partial index on the claim's order.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

const M11 = code(migration("_storage_cleanup_queue.sql"));
const M16 = code(migration("_storage_cleanup_attempts_at_settle.sql"));
const M19 = code(migration("_storage_cleanup_claim_index.sql"));

/** The columns of an `order by` or index list, `q.` dropped. */
function columns(list: string): string {
	return list.replaceAll("q.", "").trim();
}

describe("M19: the claim's index", () => {
	it("drops M11's index and creates one partial index, with its comment, and nothing else", () => {
		expect(M11).toContain(
			"create index storage_object_deletions_attempts_id_idx on public.storage_object_deletions (attempts, id);",
		);
		expect(M19).toContain(
			"drop index if exists public.storage_object_deletions_attempts_id_idx;",
		);
		expect(M19.match(/;/g)).toHaveLength(3);
		expect(M19).not.toMatch(
			/\b(function|table|grant|revoke|policy|trigger)\b|cron\./,
		);
	});

	it("indexes the order M16's claim takes rows in, over the rows it can take", () => {
		const order = /order by ([^)]*?) limit p_limit/.exec(M16)?.[1];
		expect(order).toBe("q.attempts, q.last_attempt_at nulls first, q.id");
		const index =
			/create index storage_object_deletions_claim_idx on public\.storage_object_deletions \(([^)]*)\) where parked_at is null;/.exec(
				M19,
			)?.[1];
		expect(index).toBeDefined();
		expect(columns(index ?? "")).toBe(columns(order ?? ""));
		expect(M16).toContain("where q.parked_at is null");
	});

	it("reports a mismatched order (planted negative)", () => {
		expect(columns("attempts, id")).not.toBe(
			columns("q.attempts, q.last_attempt_at nulls first, q.id"),
		);
	});
});
