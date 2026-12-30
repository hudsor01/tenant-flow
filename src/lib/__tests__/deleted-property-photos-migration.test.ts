/**
 * The nightly job that deletes the photos of deleted properties takes only
 * properties deleted 30 days ago or more, as the delete confirmations and the
 * privacy page say, and no client may call it (2026-12-30).
 */

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_deleted_property_photos\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8")
	.replace(/--.*$/gm, "")
	.replace(/\s+/g, " ");

it("deletes only the photos of properties deleted 30 days ago or more", () => {
	expect(sql.match(/delete from [\w.]+/g)).toEqual([
		"delete from public.property_images",
	]);
	expect(sql).toContain(
		"where p.status = 'inactive' and p.updated_at < now() - interval '30 days' order by i.id limit 10000 for update of i skip locked",
	);
});

it("runs every night", () => {
	expect(sql).toContain(
		"'cleanup-deleted-property-photos', '5 4 * * *', $$select public.cleanup_deleted_property_photos()$$",
	);
});

it("is security definer with an empty search_path, and no client may call it", () => {
	expect(sql).toContain("security definer set search_path to ''");
	expect(sql).toContain(
		"revoke all on function public.cleanup_deleted_property_photos() from public, anon, authenticated;",
	);
	expect(sql).not.toMatch(/\bgrant\b/);
});

it("is what the owner is told", () => {
	for (const path of [
		"src/app/(owner)/properties/page.tsx",
		"src/app/(owner)/properties/property-details.client.tsx",
		"src/components/properties/properties.tsx",
	]) {
		expect(readFileSync(path, "utf8").replace(/\s+/g, " ")).toContain(
			"photos are deleted after 30 days",
		);
	}
	expect(
		readFileSync("src/app/privacy/page.tsx", "utf8").replace(/\s+/g, " "),
	).toContain("The photos of a property you delete are deleted 30 days later");
});
