/**
 * The recurring expense refusals' copy is written once (66.4-22 review
 * finding 9): `expense-messages.ts` owns each message, every reader imports
 * it, and the applied migration's RAISE text and unique index name match it.
 * The last-date-before-entry refusal (66.4-22 review cycle 4) is raised by
 * `_expense_invariants.sql` with the edit form's words, the date filled in by
 * `to_char(..., 'Mon FMDD, YYYY')`, which must print what `formatDate` does.
 * The entry-date refusal (66.4-22 review cycle 5) is raised by
 * `_expense_entry_date_guard.sql` the same way, under 22023, as is the
 * entry-after-last-date refusal, and that migration raises the last-date
 * refusal again with the same words. `_expense_recurrence_bounds.sql`
 * (66.4-22, M9) replaces both trigger bodies again, and
 * `_expense_refusal_hints.sql` (66.4-22 review cycle 7, M10) replaces them
 * and the RPC once more, adding only a HINT to each date refusal, so M10 now
 * holds the live text of all five and each is read there too. The HINT
 * tokens themselves are pinned by `expense-refusal-hints-migration.test.ts`.
 * Each migration is found by its suffix, so the prod-assigned timestamp the
 * file is renamed to after `apply_migration` needs no edit here.
 */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatDate } from "#lib/formatters/date";
import {
	EXPENSE_RECURRENCE_DATE_KEY,
	RECURRENCE_DATE_TAKEN_MESSAGE,
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	RECURRENCE_LAST_DATE_ORDER_MESSAGE,
	recurrenceEntryAfterLastDateMessage,
	recurrenceEntryDateMessage,
	recurrenceLastDateBeforeEntryMessage,
} from "../expense-messages";

const MIGRATIONS = "supabase/migrations";

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

function recurrencesMigration(): string {
	return migration("_expense_recurrences.sql");
}

/** The SQL with every run of whitespace collapsed to one space. */
function collapsed(sql: string): string {
	return sql.replace(/\s+/g, " ");
}

/**
 * Postgres's `Mon` (English, never localised without the TM prefix) and
 * `FMDD` (day of the month without its leading zero): what
 * `to_char(date, 'Mon FMDD, YYYY')` prints for a YYYY-MM-DD day.
 */
const POSTGRES_MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
] as const;

function postgresMonFmddYyyy(day: string): string {
	const [year, month, date] = day.split("-").map(Number);
	return `${POSTGRES_MONTHS[(month ?? 1) - 1]} ${date}, ${year}`;
}

/** The SQL string literal of `text` ('' for each quote). */
function sqlLiteral(text: string): string {
	return `'${text.replaceAll("'", "''")}'`;
}

describe("recurring expense refusal copy", () => {
	it.each([
		[
			"first-date cap",
			RECURRENCE_FIRST_DATE_CAP_MESSAGE,
			"_expense_recurrences.sql",
		],
		[
			"last-date order",
			RECURRENCE_LAST_DATE_ORDER_MESSAGE,
			"_expense_recurrences.sql",
		],
		[
			"first-date cap",
			RECURRENCE_FIRST_DATE_CAP_MESSAGE,
			"_expense_refusal_hints.sql",
		],
		[
			"last-date order",
			RECURRENCE_LAST_DATE_ORDER_MESSAGE,
			"_expense_refusal_hints.sql",
		],
	])(
		"the RPC raises the %s refusal with the constant's text under 22023 (%s)",
		(_name, message, suffix) => {
			const raise = new RegExp(
				`raise exception ${sqlLiteral(message).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+using errcode = '22023'`,
			);
			expect(migration(suffix)).toMatch(raise);
		},
	);

	it.each([
		"_expense_invariants.sql",
		"_expense_entry_date_guard.sql",
		"_expense_recurrence_bounds.sql",
		"_expense_refusal_hints.sql",
	])(
		"the rule check in %s raises the last-date-before-entry refusal with the helper's text under 22023",
		(suffix) => {
			const raise = collapsed(
				`raise exception ${sqlLiteral(recurrenceLastDateBeforeEntryMessage("%"))}, to_char(v_last_added, 'Mon FMDD, YYYY') using errcode = '22023'`,
			);
			expect(collapsed(migration(suffix))).toContain(raise);
		},
	);

	it.each([
		"_expense_entry_date_guard.sql",
		"_expense_recurrence_bounds.sql",
		"_expense_refusal_hints.sql",
	])(
		"the entry check in %s raises the entry-date refusal with the helper's text under 22023",
		(suffix) => {
			const raise = collapsed(
				`raise exception ${sqlLiteral(recurrenceEntryDateMessage("%"))}, to_char(v_rule_next, 'Mon FMDD, YYYY') using errcode = '22023',`,
			);
			expect(collapsed(migration(suffix))).toContain(raise);
		},
	);

	it.each([
		"_expense_entry_date_guard.sql",
		"_expense_recurrence_bounds.sql",
		"_expense_refusal_hints.sql",
	])(
		"the entry check in %s raises the entry-after-last-date refusal with the helper's text under 22023",
		(suffix) => {
			const raise = collapsed(
				`raise exception ${sqlLiteral(recurrenceEntryAfterLastDateMessage("%"))}, to_char(v_rule_end, 'Mon FMDD, YYYY') using errcode = '22023',`,
			);
			expect(collapsed(migration(suffix))).toContain(raise);
		},
	);

	it.each([
		"2026-01-01",
		"2026-02-28",
		"2026-03-09",
		"2026-04-30",
		"2026-05-15",
		"2026-06-01",
		"2026-07-04",
		"2026-08-31",
		"2026-09-05",
		"2026-10-10",
		"2026-11-26",
		"2026-12-31",
	])("formatDate prints %s as to_char(..., 'Mon FMDD, YYYY') does", (day) => {
		expect(formatDate(day)).toBe(postgresMonFmddYyyy(day));
	});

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
