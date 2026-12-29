-- Retires the bulk-imports storage bucket (METER-03, 2026-12-28). CSV imports
-- are read in the browser, so nothing in the app writes to it, but any
-- signed-in user could, outside their storage limit. Its last files were
-- removed by storage-cleanup first. The empty bucket itself is deleted through
-- the Storage API: storage.protect_delete refuses SQL.
--
-- ROLLBACK: rollbacks/20261229003524_retire_bulk_imports.rollback.sql

do $check$
begin
	if exists (select 1 from storage.objects where bucket_id = 'bulk-imports') then
		raise exception 'bulk-imports still holds files';
	end if;
end;
$check$;

drop policy if exists "Allow authenticated users to read their own CSV files" on storage.objects;
drop policy if exists "Allow authenticated users to upload CSV to their folder" on storage.objects;
drop policy if exists "Allow authenticated users to delete their own CSV files" on storage.objects;

alter table public.storage_object_deletions
	drop constraint storage_object_deletions_bucket_id_check,
	add constraint storage_object_deletions_bucket_id_check
		check (bucket_id in (
			'tenant-documents', 'maintenance-photos', 'avatars',
			'property-images', 'inspection-photos'
		));

-- As in production, without bulk-imports.
create or replace function public.purge_deleted_accounts()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user record;
  v_purged integer := 0;
begin
  for v_user in
    select u.id
    from public.users as u
    where u.anonymized_at < now() - interval '7 years'
    order by u.anonymized_at
    limit 100
    for update skip locked
  loop
    begin
      insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
      select o.bucket_id, o.name, v_user.id::text
      from storage.objects as o
      where coalesce(o.owner::text, o.owner_id) = v_user.id::text
        and o.bucket_id in ('tenant-documents', 'maintenance-photos', 'avatars',
                            'property-images', 'inspection-photos')
      on conflict (bucket_id, object_path) do nothing;
      -- Documents before leases: the trigger that queues their files finds a
      -- signed lease's owner through the lease. Leases before tenants, which
      -- they restrict. Requests before the account, which they reference
      -- without a cascade.
      delete from public.documents where owner_user_id = v_user.id;
      delete from public.leases where owner_user_id = v_user.id;
      delete from public.maintenance_requests where owner_user_id = v_user.id;
      delete from public.users where id = v_user.id;
      v_purged := v_purged + 1;
    exception when others then
      raise warning 'purge_deleted_accounts: failed for %: %', v_user.id, sqlerrm;
    end;
  end loop;
  return v_purged;
end;
$function$;
