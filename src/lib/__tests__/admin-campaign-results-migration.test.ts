/**
 * `get_admin_campaign_results` reads every account and its payments as a
 * SECURITY DEFINER, so it must refuse everyone who is not an admin before it
 * reads anything (phase 66.8, CAMP-02).
 */

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_admin_campaign_results\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8");

it("checks is_admin() as its first statement", () => {
	expect(sql).toMatch(
		/security definer\nset search_path = ''\nas \$function\$\ndeclare\n(?:\t[^\n]+;\n)+begin\n\tif \(select public\.is_admin\(\)\) is not true then\n\t\traise exception 'unauthorized' using errcode = '42501';\n\tend if;\n/,
	);
});

it("is callable by signed-in sessions only", () => {
	const signature = "public.get_admin_campaign_results(integer)";
	const revoke = `revoke all on function ${signature} from public, anon, authenticated;`;
	const grant = `grant execute on function ${signature} to authenticated;`;
	expect(sql.match(/^grant .*$/gm)).toEqual([grant]);
	expect(sql.indexOf(revoke)).toBeGreaterThan(-1);
	expect(sql.indexOf(revoke)).toBeLessThan(sql.indexOf(grant));
});

it("leaves out admins and the synthetic test accounts", () => {
	expect(sql).toContain("and u.is_admin is not true");
	expect(sql).toContain("and u.email not ilike '%@tenantflow.app'");
	expect(sql).toContain(
		"and (u.is_admin is true or u.email ilike '%@tenantflow.app')",
	);
});
