-- The photos of a deleted property are deleted 30 days later (2026-12-30).
--
-- Deleting a property in the app only sets status 'inactive', so its photos
-- stayed in property-images, a public bucket, open to anyone with their
-- address. This nightly job deletes their rows; the delete queues the files
-- for storage-cleanup (20261230151304). Everything else about the property is
-- kept. An account's properties are set 'inactive' when it is deleted, so its
-- photos follow the same rule.
--
-- properties.updated_at dates the delete: set_updated_at() stamps every
-- update, so a later change only makes the 30 days start again.

create function public.cleanup_deleted_property_photos()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_deleted integer;
begin
  delete from public.property_images
  where id in (
    select i.id
    from public.property_images i
    join public.properties p on p.id = i.property_id
    where p.status = 'inactive'
      and p.updated_at < now() - interval '30 days'
    order by i.id
    limit 10000
    for update of i skip locked
  );
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

comment on function public.cleanup_deleted_property_photos() is
  'Nightly: deletes the photo rows of properties that have been inactive (deleted) for 30 days; the delete queues their files. Not executable by any client role.';

revoke all on function public.cleanup_deleted_property_photos() from public, anon, authenticated;

select cron.schedule(
  'cleanup-deleted-property-photos', '5 4 * * *',
  $$select public.cleanup_deleted_property_photos()$$
);
