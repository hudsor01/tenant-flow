/** Migration *_maintenance_completion_notes: its limit is the form's. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { VALIDATION_LIMITS } from "#lib/constants/billing";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

it("limits the completion note to the length the form allows", () => {
	const files = readdirSync(MIGRATIONS).filter((f) =>
		f.endsWith("_maintenance_completion_notes.sql"),
	);
	expect(files).toHaveLength(1);
	const sql = readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
	expect(sql).toContain(
		`char_length(completion_notes) <= ${VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH})`,
	);
});
