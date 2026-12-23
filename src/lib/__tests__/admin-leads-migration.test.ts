/**
 * `get_admin_leads` reads every account's email, campaign and payments as a
 * SECURITY DEFINER, so it must refuse everyone who is not an admin before it
 * reads anything (phase 66.8, CAMP-01).
 */

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_admin_leads\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8");

it("checks is_admin() as its first statement", () => {
	expect(sql).toMatch(
		/security definer\nset search_path = ''\nas \$function\$\ndeclare\n\tv_result jsonb;\nbegin\n\tif \(select public\.is_admin\(\)\) is not true then\n\t\traise exception 'unauthorized' using errcode = '42501';\n\tend if;\n/,
	);
});

it("is callable by signed-in sessions only", () => {
	const signature = "public.get_admin_leads(text, integer, integer)";
	const revoke = `revoke all on function ${signature} from public, anon, authenticated;`;
	const grant = `grant execute on function ${signature} to authenticated;`;
	expect(sql.match(/^grant .*$/gm)).toEqual([grant]);
	expect(sql.indexOf(revoke)).toBeGreaterThan(-1);
	expect(sql.indexOf(revoke)).toBeLessThan(sql.indexOf(grant));
});

it("leaves out admins and the synthetic test accounts", () => {
	expect(sql).toContain("where u.is_admin is not true");
	expect(sql).toContain("and u.email not ilike '%@tenantflow.app'");
});
