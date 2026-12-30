/**
 * Deleting a property photo queues its file for removal. The queue function
 * runs as the database owner, so it must take the file from storage.objects,
 * never from another owner, and no client may call it (2026-12-30).
 */

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const file = readdirSync("supabase/migrations").find((name) =>
	/^\d{14}_property_photo_file_cleanup\.sql$/.test(name),
);
const sql = readFileSync(`supabase/migrations/${file}`, "utf8")
	.replace(/--.*$/gm, "")
	.replace(/\s+/g, " ");

it("runs after each delete of property_images rows", () => {
	expect(sql).toContain(
		"create trigger trg_property_images_enqueue_deleted_files after delete on public.property_images referencing old table as deleted_images for each statement execute function public.enqueue_deleted_property_image_files();",
	);
});

it("queues only an existing file, kept only by its owner's other rows", () => {
	expect(sql).toContain(
		"join storage.objects o on o.bucket_id = 'property-images' and o.name = i.image_url",
	);
	expect(sql).toContain(
		"continue when exists ( select 1 from public.property_images p join public.properties pr on pr.id = p.property_id where p.image_url = r.name and (v_owner is null or pr.owner_user_id::text = v_owner) );",
	);
});

it("leaves another owner's file, and one whose owner is unknown", () => {
	const guard = sql.indexOf(
		"if v_actor is not null then continue when v_owner is null or v_owner <> v_actor::text; end if;",
	);
	expect(guard).toBeGreaterThan(-1);
	expect(guard).toBeLessThan(
		sql.indexOf("insert into public.storage_object_deletions"),
	);
});

it("is security definer with an empty search_path, and no client may call it", () => {
	expect(sql).toContain("security definer set search_path to ''");
	expect(sql).toContain(
		"revoke all on function public.enqueue_deleted_property_image_files() from public, anon, authenticated;",
	);
	expect(sql).not.toMatch(/\bgrant\b/);
});
