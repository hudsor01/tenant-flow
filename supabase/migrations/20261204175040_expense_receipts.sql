-- Receipts attach to an expense (phase 66.4, EXP-04; D-18, D-19, C-6).
--
-- A receipt is an ordinary document: a documents row with
-- entity_type = 'expense' and a file in the private tenant-documents bucket
-- at expense/<expense id>/<ts>-<name>. The quota, the vault, the orphan
-- cleanup and the bucket's MIME and 10 MiB rules then apply unchanged (D-19).
--
-- The database enumerates document entity types in six places. This
-- migration adds one expense branch to each, keyed on
-- expenses.owner_user_id (added by 20261204100000_expenses_any_property_cost,
-- which must be applied first):
--   1-4. The permissive storage.objects policies "Owners upload|view|update|
--        delete tenant documents". Each predicate is rebuilt from the CURRENT
--        production text (pg_policies, read 2026-12-03; copy in
--        .planning/phases/66.4-record-any-expense/prod-baseline/policies.sql),
--        not from the 2026-04 migration, with the expense branch appended as
--        the last term of its OR group. expense-receipts-migration.test.ts
--        checks that each predicate minus that branch equals production, so
--        no existing branch can be dropped (RESEARCH Pitfall 8).
--   5.   public.cleanup_orphan_documents(): deletes a documents row whose
--        expense row is gone (a hard delete, or the cascade from deleting a
--        maintenance request). A soft-deleted expense keeps its receipts.
--   6.   public.storage_object_owner(): charges a receipt's bytes to the
--        expense's owner when storage.objects.owner is null (C-6), so
--        get_owner_storage_usage counts them.
-- Both functions are CREATE OR REPLACE with unchanged signatures, so their
-- ACLs are kept.
--
-- Not changed: no CHECK on documents.entity_type exists in production, so
-- there is nothing to extend on the documents side. The RESTRICTIVE
-- objects_insert_requires_active_plan policy already covers the bucket.
-- Quota enforcement stays behind app_config.storage_enforcement_enabled,
-- which is 'false' in production and is not touched here; receipt bytes still
-- count in usage.
--
-- After apply (plan 13): run the storage queries of
-- scripts/verify-security-posture.md and the documents-cross-entity
-- integration test.
--
-- The predicate text keeps production's catalog casing; this file is pure
-- ASCII.

begin;

drop policy if exists "Owners upload tenant documents" on storage.objects;
create policy "Owners upload tenant documents" on storage.objects as permissive for INSERT to authenticated
  with check (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'expense'::text) AND ((storage.foldername(name))[2] IN ( SELECT (expenses.id)::text AS id
   FROM expenses
  WHERE (expenses.owner_user_id = ( SELECT auth.uid() AS uid))))))));

drop policy if exists "Owners view tenant documents" on storage.objects;
create policy "Owners view tenant documents" on storage.objects as permissive for SELECT to authenticated
  using (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'expense'::text) AND ((storage.foldername(name))[2] IN ( SELECT (expenses.id)::text AS id
   FROM expenses
  WHERE (expenses.owner_user_id = ( SELECT auth.uid() AS uid))))))));

drop policy if exists "Owners update tenant documents" on storage.objects;
create policy "Owners update tenant documents" on storage.objects as permissive for UPDATE to authenticated
  using (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'expense'::text) AND ((storage.foldername(name))[2] IN ( SELECT (expenses.id)::text AS id
   FROM expenses
  WHERE (expenses.owner_user_id = ( SELECT auth.uid() AS uid))))))))
  with check (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'expense'::text) AND ((storage.foldername(name))[2] IN ( SELECT (expenses.id)::text AS id
   FROM expenses
  WHERE (expenses.owner_user_id = ( SELECT auth.uid() AS uid))))))));

drop policy if exists "Owners delete tenant documents" on storage.objects;
create policy "Owners delete tenant documents" on storage.objects as permissive for DELETE to authenticated
  using (((bucket_id = 'tenant-documents'::text) AND (array_length(storage.foldername(name), 1) = 2) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND ((((storage.foldername(name))[1] = 'property'::text) AND ((storage.foldername(name))[2] IN ( SELECT (properties.id)::text AS id
   FROM properties
  WHERE (properties.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'lease'::text) AND ((storage.foldername(name))[2] IN ( SELECT (leases.id)::text AS id
   FROM leases
  WHERE (leases.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'tenant'::text) AND ((storage.foldername(name))[2] IN ( SELECT (tenants.id)::text AS id
   FROM tenants
  WHERE (tenants.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'maintenance_request'::text) AND ((storage.foldername(name))[2] IN ( SELECT (maintenance_requests.id)::text AS id
   FROM maintenance_requests
  WHERE (maintenance_requests.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'inspection'::text) AND ((storage.foldername(name))[2] IN ( SELECT (inspections.id)::text AS id
   FROM inspections
  WHERE (inspections.owner_user_id = ( SELECT auth.uid() AS uid))))) OR (((storage.foldername(name))[1] = 'expense'::text) AND ((storage.foldername(name))[2] IN ( SELECT (expenses.id)::text AS id
   FROM expenses
  WHERE (expenses.owner_user_id = ( SELECT auth.uid() AS uid))))))));

create or replace function public.cleanup_orphan_documents()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  delete from public.documents d
  where (
    d.entity_type = 'property'
    and not exists (select 1 from public.properties p where p.id = d.entity_id)
  )
  or (
    d.entity_type = 'lease'
    and not exists (select 1 from public.leases l where l.id = d.entity_id)
  )
  or (
    d.entity_type = 'tenant'
    and not exists (select 1 from public.tenants t where t.id = d.entity_id)
  )
  or (
    d.entity_type = 'maintenance_request'
    and not exists (select 1 from public.maintenance_requests m where m.id = d.entity_id)
  )
  or (
    d.entity_type = 'inspection'
    and not exists (select 1 from public.inspections i where i.id = d.entity_id)
  )
  or (
    d.entity_type = 'expense'
    and not exists (select 1 from public.expenses e where e.id = d.entity_id)
  );
end;
$function$;

create or replace function public.storage_object_owner(p_bucket text, p_name text)
 returns uuid
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case p_bucket
    when 'avatars' then
      nullif((storage.foldername(p_name))[1], '')::uuid
    when 'property-images' then
      (select p.owner_user_id from public.properties p
        where p.id = nullif((storage.foldername(p_name))[1], '')::uuid)
    when 'inspection-photos' then
      (select i.owner_user_id from public.inspections i
        where i.id = nullif((storage.foldername(p_name))[1], '')::uuid)
    when 'maintenance-photos' then
      (select m.owner_user_id from public.maintenance_requests m
        where m.id = nullif((storage.foldername(p_name))[1], '')::uuid)
    when 'tenant-documents' then
      case (storage.foldername(p_name))[1]
        when 'property' then
          (select p.owner_user_id from public.properties p
            where p.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'lease' then
          (select l.owner_user_id from public.leases l
            where l.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'tenant' then
          (select t.owner_user_id from public.tenants t
            where t.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'maintenance_request' then
          (select m.owner_user_id from public.maintenance_requests m
            where m.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'inspection' then
          (select i.owner_user_id from public.inspections i
            where i.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        when 'expense' then
          (select e.owner_user_id from public.expenses e
            where e.id = nullif((storage.foldername(p_name))[2], '')::uuid)
        else null
      end
    else null
  end;
$function$;

commit;
