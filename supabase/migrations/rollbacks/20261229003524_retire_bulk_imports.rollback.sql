-- Rollback of retire_bulk_imports.sql. Create the private bucket again first,
-- if uploads should work: this restores only its policies and names.

create policy "Allow authenticated users to read their own CSV files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'bulk-imports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Allow authenticated users to upload CSV to their folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'bulk-imports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and storage.extension(name) = 'csv'
  );

create policy "Allow authenticated users to delete their own CSV files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'bulk-imports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

alter table public.storage_object_deletions
	drop constraint storage_object_deletions_bucket_id_check,
	add constraint storage_object_deletions_bucket_id_check
		check (bucket_id in (
			'tenant-documents', 'maintenance-photos', 'avatars',
			'property-images', 'inspection-photos', 'bulk-imports'
		));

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
                            'property-images', 'inspection-photos', 'bulk-imports')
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
