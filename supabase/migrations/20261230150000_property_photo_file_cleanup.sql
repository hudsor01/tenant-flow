-- A deleted property photo takes its file with it (2026-12-30).
--
-- Deleting a property photo removed its row and left its file, still open to
-- anyone with its address, because property-images is a public bucket. The app
-- asked Storage to remove the file as the owner, but owners have had no SELECT
-- policy on this bucket since 20260419220000 (it let any account list every
-- photo), and Storage answers a remove of files the caller cannot see with
-- success and removes nothing.
--
-- So the row's delete queues the file for storage-cleanup, as a deleted
-- document or maintenance photo does. It also covers rows deleted with their
-- property. A file another of the
-- owner's photo rows still names is kept. Photos of a property
-- the owner deletes in the app stay, because that delete only hides it.
--
-- Files left behind before this are not queued here.

create function public.enqueue_deleted_property_image_files()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  r       record;
  v_owner text;
begin
  for r in
    select distinct o.name, o.owner, o.owner_id
    from deleted_images i
    join storage.objects o
      on o.bucket_id = 'property-images'
     and o.name = i.image_url
    where btrim(i.image_url) <> ''
  loop
    v_owner := coalesce(r.owner::text, r.owner_id);
    if v_owner is null then
      begin
        v_owner := public.storage_object_owner('property-images', r.name)::text;
      exception when others then
        v_owner := null;
      end;
    end if;
    -- A server session (cron, the service role, postgres) is trusted.
    if v_actor is not null then
      -- Unprovable or another owner's: left in place, never removed.
      continue when v_owner is null or v_owner <> v_actor::text;
    end if;
    -- Only the file owner's own rows keep it: any account can write a row that
    -- names this path. With no known owner, any row keeps it.
    continue when exists (
      select 1
      from public.property_images p
      join public.properties pr on pr.id = p.property_id
      where p.image_url = r.name
        and (v_owner is null or pr.owner_user_id::text = v_owner)
    );
    insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
    values ('property-images', r.name, nullif(btrim(v_owner), ''))
    on conflict (bucket_id, object_path) do nothing;
  end loop;
  return null;
end;
$function$;

comment on function public.enqueue_deleted_property_image_files() is
  'AFTER DELETE ... FOR EACH STATEMENT on property_images: queues a deleted photo''s file in storage_object_deletions when no other row of the file''s owner names it and the deleting session owns it (or is the server). Not executable by any client role.';

revoke all on function public.enqueue_deleted_property_image_files() from public, anon, authenticated;

create trigger trg_property_images_enqueue_deleted_files
  after delete on public.property_images
  referencing old table as deleted_images
  for each statement
  execute function public.enqueue_deleted_property_image_files();
