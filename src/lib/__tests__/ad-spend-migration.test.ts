/**
 * Ad spend (phase 66.8, CAMP-03): the table is closed to browsers, and the
 * SECURITY DEFINER functions over it refuse everyone who is not an admin
 * before they read or write anything.
 */

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_ad_spend\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8");

it("checks is_admin() first in both functions", () => {
	expect(
		sql.match(
			/security definer\nset search_path = ''\nas \$function\$\ndeclare\n(?:\t[^\n]+;\n)+begin\n\tif \(select public\.is_admin\(\)\) is not true then\n\t\traise exception 'unauthorized' using errcode = '42501';\n\tend if;\n/g,
		),
	).toHaveLength(2);
	expect(sql.match(/security definer\n/g)).toHaveLength(2);
});

it("closes the table and grants only the import to signed-in sessions", () => {
	expect(sql).toContain(
		"alter table public.ad_spend enable row level security;",
	);
	expect(sql).toContain(
		"revoke all on table public.ad_spend from public, anon, authenticated;",
	);
	const signature = "public.import_ad_spend(date, date, jsonb)";
	expect(sql).toContain(
		`revoke all on function ${signature} from public, anon, authenticated;`,
	);
	expect(sql.match(/^grant .*$/gm)).toEqual([
		`grant execute on function ${signature} to authenticated;`,
	]);
});
