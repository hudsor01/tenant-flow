/**
 * Migration `*_schedule_rent_late_alerts.sql` of phase 66.5 (plan 25;
 * ROLL-02; D-24, D-30, D-32), read as text, with its rollback.
 *
 * - It schedules the two jobs `*_rent_late_alerts.sql` left unscheduled
 *   (D-32), now that the client that renders a rent_late alert is live:
 *   queue-rent-late-alerts at 20 6 * * * and send-rent-late-alerts-drain at
 *   45 6 * * *. At 06:20 and 06:45 UTC the UTC day the queue and the claim
 *   read is the Central day (DATE-03, D-24, D-30); before 06:00 UTC it can
 *   still be the previous one (RESEARCH Pitfall 1).
 * - Each job's command is `select public.<function>()` for its own function
 *   and nothing else: never inline SQL in a job.
 * - It runs nothing else: check_cron_health names no job, so it needs no
 *   change (66.5-08).
 * - The rollback unschedules both jobs and runs nothing else.
 *
 * Files are found by suffix, not version: they are renamed to the production
 * version after the apply, and their header lines name each other.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_schedule_rent_late_alerts";

/** The one file in `dir` whose name ends with `suffix`. */
function fileBySuffix(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return files[0] ?? "";
}

/**
 * The SQL without its `--` comments, its whitespace collapsed. A comment ends
 * at `\n` or `\r`, as Postgres's lexer ends it (scan.l: non_newline is
 * [^\n\r]): stripping past a `\r` would hide the statement after it.
 */
function code(sql: string): string {
	return sql
		.replace(/--[^\n\r]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The statements of comment-stripped SQL, each without its `;`. */
function statements(sql: string): string[] {
	return sql
		.split(";")
		.map((statement) => statement.trim())
		.filter((statement) => statement !== "");
}

/** The two jobs (D-24): each one's name, UTC slot and the function it runs. */
const JOBS = [
	{
		name: "queue-rent-late-alerts",
		schedule: "20 6 * * *",
		fn: "queue_rent_late_alerts",
	},
	{
		name: "send-rent-late-alerts-drain",
		schedule: "45 6 * * *",
		fn: "invoke_send_rent_late_alerts",
	},
];

interface ScheduleCall {
	name: string;
	schedule: string;
	command: string;
}

/**
 * Every cron.schedule call in comment-stripped SQL, as (job name, schedule,
 * $$command$$), or null for a call in another form (such as a job with no
 * name).
 */
function scheduleCalls(sql: string): Array<ScheduleCall | null> {
	return [...sql.matchAll(/\bcron\.schedule\s*\(/gi)].map((match) => {
		const call =
			/^cron\.schedule\s*\(\s*'([^']*)'\s*,\s*'([^']*)'\s*,\s*\$\$(.*?)\$\$\s*\)/i.exec(
				sql.slice(match.index ?? 0),
			);
		return call === null
			? null
			: {
					name: call[1] ?? "",
					schedule: call[2] ?? "",
					command: call[3] ?? "",
				};
	});
}

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** Each planned job once, at its slot, running its own function and nothing else. */
function scheduleDefects(sql: string): string[] {
	const calls = scheduleCalls(sql);
	const defects: string[] = [];
	if (calls.length !== JOBS.length) {
		defects.push(`${calls.length} cron.schedule calls, not ${JOBS.length}`);
	}
	for (const call of calls) {
		if (call === null) {
			defects.push(
				"a cron.schedule call that is not (job name, schedule, $$command$$)",
			);
			continue;
		}
		const job = JOBS.find((planned) => planned.name === call.name);
		if (job === undefined) {
			defects.push(`${call.name}: not a planned job`);
			continue;
		}
		if (call.schedule !== job.schedule) {
			defects.push(`${call.name} at '${call.schedule}', not '${job.schedule}'`);
		}
		const fn = /^select public\.([a-z_]+)\(\)$/.exec(call.command)?.[1];
		if (fn === undefined) {
			defects.push(
				`${call.name} runs ${JSON.stringify(call.command)}, not select public.<function>()`,
			);
		} else if (fn !== job.fn) {
			defects.push(`${call.name} runs public.${fn}(), not public.${job.fn}()`);
		}
	}
	for (const job of JOBS) {
		if (!calls.some((call) => call?.name === job.name)) {
			defects.push(`no ${job.name} job`);
		}
	}
	return defects;
}

/**
 * Every statement that is not exactly one cron.schedule call: anything
 * appended after a call's closing paren (a `where false`, a second call, a
 * missing `;` between two calls) makes the statement reported.
 */
function otherStatements(sql: string): string[] {
	return statements(sql).filter(
		(statement) =>
			!/^select cron\.schedule\s*\(\s*'[^']*'\s*,\s*'[^']*'\s*,\s*\$\$[^$]*\$\$\s*\)$/i.test(
				statement,
			),
	);
}

/**
 * A planned job the rollback leaves scheduled or unschedules twice, and
 * anything else it runs.
 */
function rollbackDefects(sql: string): string[] {
	const defects: string[] = [];
	const unscheduled: string[] = [];
	for (const statement of statements(sql)) {
		const name = /^select cron\.unschedule\('([^']*)'\)$/i.exec(statement)?.[1];
		if (name !== undefined && JOBS.some((job) => job.name === name)) {
			if (unscheduled.includes(name)) {
				// pg_cron's cron.unschedule(name) raises for a job no longer there,
				// which can leave the other job scheduled.
				defects.push(`${name} unscheduled twice`);
			}
			unscheduled.push(name);
		} else {
			defects.push(`runs ${statement}`);
		}
	}
	for (const job of JOBS) {
		if (!unscheduled.includes(job.name)) {
			defects.push(`${job.name} stays scheduled`);
		}
	}
	return defects;
}

/**
 * The rollback carries the migration's version, the migration's Rollback line
 * names it, and the rollback's first line names the migration.
 */
/**
 * The text from the first "\nselect " to the end of the file is BODY, byte
 * for byte, so nothing can hide behind a `--` inside a $$ command.
 */
function bodyDefects(raw: string): string[] {
	const below = raw.slice(raw.indexOf("\nselect "));
	return below === BODY
		? []
		: ["the text below the header is not the two calls"];
}

function pairingDefects(
	migrationFile: string,
	migrationRaw: string,
	rollbackFile: string,
	rollbackRaw: string,
): string[] {
	const defects: string[] = [];
	if (rollbackFile !== migrationFile.replace(/\.sql$/, ".rollback.sql")) {
		defects.push(`${rollbackFile} is not the rollback of ${migrationFile}`);
	}
	if (!migrationRaw.includes(`\n-- Rollback: rollbacks/${rollbackFile}.\n`)) {
		defects.push(`the Rollback line does not name rollbacks/${rollbackFile}`);
	}
	if (!rollbackRaw.startsWith(`-- Rollback of ${migrationFile}:`)) {
		defects.push(`the rollback does not name ${migrationFile}`);
	}
	return defects;
}

const MIGRATION_FILE = fileBySuffix(MIGRATIONS, `${NAME}.sql`);
const ROLLBACK_FILE = fileBySuffix(ROLLBACKS, `${NAME}.rollback.sql`);
const RAW = readFileSync(join(MIGRATIONS, MIGRATION_FILE), "utf8");
const RAW_ROLLBACK = readFileSync(join(ROLLBACKS, ROLLBACK_FILE), "utf8");
const SQL = code(RAW);
const ROLLBACK = code(RAW_ROLLBACK);
/** The comment block above the first statement. */
const HEADER = RAW.slice(0, RAW.indexOf("\nselect "));
/**
 * Everything below the header, byte for byte. code() strips `--` to the end
 * of a line even inside a $$ command, where Postgres reads it as text, so the
 * checks on SQL cannot see what a crafted command hides behind one.
 */
const BODY =
	"\nselect cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select public.queue_rent_late_alerts()$$);\nselect cron.schedule('send-rent-late-alerts-drain', '45 6 * * *', $$select public.invoke_send_rent_late_alerts()$$);\n";

describe("the late-rent jobs, scheduled now that the client is live (D-32)", () => {
	it("schedules the queue at 06:20 UTC and the drain at 06:45 UTC, each running its own function", () => {
		expect(scheduleDefects(SQL)).toEqual([]);
	});

	it("runs nothing else: no flag, grant or check_cron_health change", () => {
		expect(otherStatements(SQL)).toEqual([]);
	});

	it("holds exactly the two calls below its header, byte for byte", () => {
		expect(bodyDefects(RAW)).toEqual([]);
	});

	it("records D-32's precondition, the Central-day slots and check_cron_health", () => {
		for (const phrase of [
			"D-32",
			"44139b230",
			"DATE-03",
			"D-24",
			"D-30",
			"06:20 UTC",
			"06:45 UTC",
			"check_cron_health needs no change",
		]) {
			expect(HEADER, phrase).toContain(phrase);
		}
	});
});

describe("rollback", () => {
	it("unschedules both jobs and runs nothing else", () => {
		expect(rollbackDefects(ROLLBACK)).toEqual([]);
	});

	it("carries the migration's version, and each file names the other", () => {
		expect(
			pairingDefects(MIGRATION_FILE, RAW, ROLLBACK_FILE, RAW_ROLLBACK),
		).toEqual([]);
	});
});

describe("file hygiene", () => {
	it("is printable ASCII with \\n line ends and no backslash, with its rollback", () => {
		for (const text of [RAW, RAW_ROLLBACK]) {
			expect(
				[...text].filter((char) => {
					const charCode = char.charCodeAt(0);
					return charCode > 126 || (charCode < 32 && char !== "\n");
				}),
			).toEqual([]);
			// The MCP apply decodes `\uXXXX` text, so an escape in a comment would
			// not reach Postgres as the text these checks read.
			expect(text).not.toContain("\\");
		}
	});
});

describe("negative controls (planted defects are reported)", () => {
	it("reports the queue at 05:30 UTC, 23:30 CST on the previous day (Pitfall 1)", () => {
		expect(
			scheduleDefects(SQL.replace("'20 6 * * *'", "'30 5 * * *'")),
		).toEqual(["queue-rent-late-alerts at '30 5 * * *', not '20 6 * * *'"]);
	});

	it("reports an inline command in place of the drain's function", () => {
		expect(
			scheduleDefects(
				SQL.replace(
					"select public.invoke_send_rent_late_alerts()",
					"update public.rent_late_alerts set delivery_status = 'expired'",
				),
			),
		).toEqual([
			`send-rent-late-alerts-drain runs "update public.rent_late_alerts set delivery_status = 'expired'", not select public.<function>()`,
		]);
	});

	it("reports the drain running a function the plan does not name", () => {
		expect(
			scheduleDefects(
				SQL.replace(
					"select public.invoke_send_rent_late_alerts()",
					"select public.claim_rent_late_alerts()",
				),
			),
		).toEqual([
			"send-rent-late-alerts-drain runs public.claim_rent_late_alerts(), not public.invoke_send_rent_late_alerts()",
		]);
	});

	it("reports a third job, for a function the plan does not name", () => {
		expect(
			scheduleDefects(
				`${SQL} select cron.schedule('claim-rent-late-alerts', '50 6 * * *', $$select public.claim_rent_late_alerts()$$);`,
			),
		).toEqual([
			"3 cron.schedule calls, not 2",
			"claim-rent-late-alerts: not a planned job",
		]);
	});

	it("reports the queue scheduled as a job with no name", () => {
		expect(
			scheduleDefects(
				SQL.replace(
					"cron.schedule('queue-rent-late-alerts', ",
					"cron.schedule(",
				),
			),
		).toEqual([
			"a cron.schedule call that is not (job name, schedule, $$command$$)",
			"no queue-rent-late-alerts job",
		]);
	});

	it("reports another statement beside the two jobs", () => {
		expect(
			otherStatements(
				`${SQL} update public.app_config set value = 'true' where key = 'rent_late_delivery_enabled';`,
			),
		).toEqual([
			"update public.app_config set value = 'true' where key = 'rent_late_delivery_enabled'",
		]);
	});

	it("reports SQL appended to a schedule call (a queue that is never scheduled)", () => {
		// A function replacer: a string replacement reads `$$` as one `$`.
		const planted = SQL.replace(
			"$$select public.queue_rent_late_alerts()$$)",
			() => "$$select public.queue_rent_late_alerts()$$) where false",
		);
		expect(planted).not.toBe(SQL);
		expect(otherStatements(planted)).toEqual([
			"select cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select public.queue_rent_late_alerts()$$) where false",
		]);
	});

	it("reports two calls run together without a `;` between them", () => {
		const planted = SQL.replace(
			"$$select public.queue_rent_late_alerts()$$);",
			() => "$$select public.queue_rent_late_alerts()$$)",
		);
		expect(planted).not.toBe(SQL);
		expect(otherStatements(planted)).toHaveLength(1);
	});

	it("reports SQL hidden behind a `--` inside a $$ command", () => {
		// Postgres would schedule a no-op `select`, run the update and select a
		// text literal; with the `--` lines stripped, SQL is unchanged.
		const planted = RAW.replace(
			"select cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select public.queue_rent_late_alerts()$$);",
			() =>
				"select cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select\n-- x$$); update public.app_config set value = 'true' where key = 'rent_late_delivery_enabled'; select ($$\npublic.queue_rent_late_alerts()$$);",
		);
		expect(planted).not.toBe(RAW);
		expect(code(planted)).toBe(SQL);
		expect(bodyDefects(planted)).toEqual([
			"the text below the header is not the two calls",
		]);
	});

	it("reports a statement hidden behind a `\\r` in a header comment", () => {
		const planted = RAW.replace(
			"-- covers both jobs as they are.",
			() =>
				"-- covers both jobs as they are.\rupdate public.app_config set value = 'true' where key = 'rent_late_delivery_enabled';",
		);
		expect(planted).not.toBe(RAW);
		expect(otherStatements(code(planted))).toEqual([
			"update public.app_config set value = 'true' where key = 'rent_late_delivery_enabled'",
		]);
	});

	it("reports a statement hidden behind a `\\r` in a rollback comment", () => {
		const planted = RAW_ROLLBACK.replace(
			"select cron.unschedule('send-rent-late-alerts-drain');",
			() =>
				"select cron.unschedule('send-rent-late-alerts-drain'); -- both gone\rselect cron.schedule('send-rent-late-alerts-drain', '45 6 * * *', $$select public.invoke_send_rent_late_alerts()$$);",
		);
		expect(planted).not.toBe(RAW_ROLLBACK);
		expect(rollbackDefects(code(planted))).toEqual([
			"runs select cron.schedule('send-rent-late-alerts-drain', '45 6 * * *', $$select public.invoke_send_rent_late_alerts()$$)",
		]);
	});

	it("reports a rollback that runs SQL in front of an unschedule call", () => {
		// Postgres always runs a data-modifying CTE: this would empty app_config.
		const planted = ROLLBACK.replace(
			"select cron.unschedule('queue-rent-late-alerts');",
			() =>
				"with d as (delete from public.app_config returning 1) select cron.unschedule('queue-rent-late-alerts');",
		);
		expect(planted).not.toBe(ROLLBACK);
		expect(rollbackDefects(planted)).toEqual([
			"runs with d as (delete from public.app_config returning 1) select cron.unschedule('queue-rent-late-alerts')",
			"queue-rent-late-alerts stays scheduled",
		]);
	});

	it("reports a rollback that unschedules a job this migration did not schedule", () => {
		expect(
			rollbackDefects(
				`${ROLLBACK} select cron.unschedule('generate-rent-charges');`,
			),
		).toEqual(["runs select cron.unschedule('generate-rent-charges')"]);
	});

	it("reports a rollback that unschedules the queue twice", () => {
		const planted = ROLLBACK.replace(
			"select cron.unschedule('queue-rent-late-alerts');",
			() =>
				"select cron.unschedule('queue-rent-late-alerts'); select cron.unschedule('queue-rent-late-alerts');",
		);
		expect(planted).not.toBe(ROLLBACK);
		expect(rollbackDefects(planted)).toEqual([
			"queue-rent-late-alerts unscheduled twice",
		]);
	});

	it("reports a rollback that leaves the drain scheduled", () => {
		expect(
			rollbackDefects(
				ROLLBACK.replace(
					"select cron.unschedule('send-rent-late-alerts-drain');",
					"",
				),
			),
		).toEqual(["send-rent-late-alerts-drain stays scheduled"]);
	});

	it("reports a rollback that schedules the queue again", () => {
		expect(
			rollbackDefects(
				`${ROLLBACK} select cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select public.queue_rent_late_alerts()$$);`,
			),
		).toEqual([
			"runs select cron.schedule('queue-rent-late-alerts', '20 6 * * *', $$select public.queue_rent_late_alerts()$$)",
		]);
	});

	it("reports both files renamed with their header lines left behind", () => {
		const migrationFile = `20991231235959${NAME}.sql`;
		const rollbackFile = `20991231235959${NAME}.rollback.sql`;
		expect(
			pairingDefects(migrationFile, RAW, rollbackFile, RAW_ROLLBACK),
		).toEqual([
			`the Rollback line does not name rollbacks/${rollbackFile}`,
			`the rollback does not name ${migrationFile}`,
		]);
	});

	it("reports a rollback renamed to another version", () => {
		const rollbackFile = `20991231235959${NAME}.rollback.sql`;
		expect(
			pairingDefects(MIGRATION_FILE, RAW, rollbackFile, RAW_ROLLBACK),
		).toEqual([
			`${rollbackFile} is not the rollback of ${MIGRATION_FILE}`,
			`the Rollback line does not name rollbacks/${rollbackFile}`,
		]);
	});
});
