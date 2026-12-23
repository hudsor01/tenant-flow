/** Migration *_phone_e164 (LEFT-05): every phone column goes through it. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const files = readdirSync(MIGRATIONS).filter((f) =>
	f.endsWith("_phone_e164.sql"),
);
const sql = readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
const types = readFileSync(
	join(process.cwd(), "src/types/supabase.ts"),
	"utf8",
);

/** Every phone column of the public tables, from the generated types. */
const phoneColumns = [
	...types.matchAll(/^\t{3}(\w+): \{\n\t{4}Row: \{\n([\s\S]*?)\n\t{4}\};/gm),
].flatMap(([, table, row]) =>
	[...(row ?? "").matchAll(/^\t{5}(\w*phone): /gm)].map(
		(column): [string, string] => [table ?? "", column[1] ?? ""],
	),
);

describe("phones are stored in E.164", () => {
	it("finds the phone columns", () => {
		expect(files).toHaveLength(1);
		expect(phoneColumns).toContainEqual(["tenants", "phone"]);
		expect(phoneColumns).toContainEqual(["vendors", "phone"]);
		expect(phoneColumns.length).toBeGreaterThanOrEqual(9);
	});

	it.each(phoneColumns)("%s.%s is normalized on write", (table, column) => {
		const trigger = new RegExp(
			`before insert or update of ([\\w,\\s]+?) on public\\.${table}\\n`,
		).exec(sql);
		expect(trigger?.[1]?.split(/,\s*/)).toContain(column);
		const branch = new RegExp(
			`when [^\\n]*'${table}'[^\\n]* then\\n([\\s\\S]*?)(?=\\n    when |\\n  end case)`,
		).exec(sql);
		expect(branch?.[1]).toContain(
			`new.${column} := public.to_e164(new.${column});`,
		);
	});
});
