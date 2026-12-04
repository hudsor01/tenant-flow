/**
 * The recurring expense refusals' copy is written once (66.4-22 review
 * finding 9): `expense-messages.ts` owns each message, every reader imports
 * it, and the applied migration's RAISE text and unique index name match it.
 * The migration is found by its suffix, so the prod-assigned timestamp the
 * file is renamed to after `apply_migration` needs no edit here.
 */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	EXPENSE_RECURRENCE_DATE_KEY,
	RECURRENCE_DATE_TAKEN_MESSAGE,
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	RECURRENCE_LAST_DATE_ORDER_MESSAGE,
} from "../expense-messages";

const MIGRATIONS = "supabase/migrations";

function recurrencesMigration(): string {
	const files = readdirSync(MIGRATIONS).filter((file) =>
		file.endsWith("_expense_recurrences.sql"),
	);
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

/** The SQL string literal of `text` ('' for each quote). */
function sqlLiteral(text: string): string {
	return `'${text.replaceAll("'", "''")}'`;
}

describe("recurring expense refusal copy", () => {
	it.each([
		["first-date cap", RECURRENCE_FIRST_DATE_CAP_MESSAGE],
		["last-date order", RECURRENCE_LAST_DATE_ORDER_MESSAGE],
	])(
		"the RPC raises the %s refusal with the constant's text under 22023",
		(_name, message) => {
			const raise = new RegExp(
				`raise exception ${sqlLiteral(message).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+using errcode = '22023'`,
			);
			expect(recurrencesMigration()).toMatch(raise);
		},
	);

	it("the migration creates the unique index the date-taken copy names", () => {
		expect(recurrencesMigration()).toContain(
			`create unique index ${EXPENSE_RECURRENCE_DATE_KEY}`,
		);
	});

	it.each([
		RECURRENCE_FIRST_DATE_CAP_MESSAGE,
		RECURRENCE_LAST_DATE_ORDER_MESSAGE,
		RECURRENCE_DATE_TAKEN_MESSAGE,
	])("no production file under src/ writes %j out", (message) => {
		const files = execFileSync("git", ["grep", "-lF", message, "--", "src"], {
			encoding: "utf8",
		})
			.trim()
			.split("\n")
			.filter((file) => !/__tests__|\.test\.tsx?$/.test(file));
		expect(files).toEqual(["src/lib/validation/expense-messages.ts"]);
	});
});
