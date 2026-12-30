/**
 * `get_admin_campaign_steps` reads every visitor's recorded steps as a
 * SECURITY DEFINER, so it must refuse everyone who is not an admin before it
 * reads anything (phase 66.8, CAMP-05, CAMP-06).
 */

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_admin_campaign_steps\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
const GATE =
	/security definer\nset search_path = ''\nas \$function\$\ndeclare\n(?:\t[^\n]+;\n)+begin\n\tif \(select public\.is_admin\(\)\) is not true then\n\t\traise exception 'unauthorized' using errcode = '42501';\n\tend if;\n/;

it("checks is_admin() as its first statement", () => {
	expect(sql).toMatch(GATE);
	// Negative control: a check a null answer would pass is not this check.
	expect(sql.replace("is not true then", "= false then")).not.toMatch(GATE);
});

it("is callable by signed-in sessions only", () => {
	const signature = "public.get_admin_campaign_steps(integer)";
	const revoke = `revoke all on function ${signature} from public, anon, authenticated;`;
	const grant = `grant execute on function ${signature} to authenticated;`;
	expect(sql.match(/^grant .*$/gm)).toEqual([grant]);
	expect(sql.indexOf(revoke)).toBeGreaterThan(-1);
	expect(sql.indexOf(revoke)).toBeLessThan(sql.indexOf(grant));
});

it("leaves out admins and the synthetic test accounts", () => {
	expect(sql).toContain(
		"and (u.is_admin is true or u.email ilike '%@tenantflow.app')",
	);
});
