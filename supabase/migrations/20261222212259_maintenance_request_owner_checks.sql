-- Creating and editing a maintenance request follow the same ownership rules:
-- its unit and its tenant belong to the request's owner (v10.0 LEFT-01).
--
-- The UPDATE side is a trigger, as reject_cross_owner_lease_fk() is for leases
-- (20260710060840): it runs only when the unit or the tenant changes, so an
-- older row that breaks the rule can still have its status or notes edited.
-- A WITH CHECK on the UPDATE policy would refuse every edit of such a row.

-- 1. INSERT: the policy already checks the unit; it now checks the tenant too.
drop policy if exists maintenance_requests_insert_owner on public.maintenance_requests;
create policy maintenance_requests_insert_owner
  on public.maintenance_requests
  for insert
  to authenticated
  with check (
    owner_user_id = (select public.get_current_owner_user_id())
    and unit_id in (
      select u.id from public.units u
      where u.owner_user_id = (select public.get_current_owner_user_id())
    )
    and tenant_id in (
      select t.id from public.tenants t
      where t.owner_user_id = (select public.get_current_owner_user_id())
    )
  );

-- 2. UPDATE: a changed unit or tenant must belong to the request's owner.
create or replace function public.reject_cross_owner_maintenance_fk()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if new.unit_id is distinct from old.unit_id
     and not exists (
       select 1 from public.units u
       where u.id = new.unit_id
         and u.owner_user_id = new.owner_user_id
     )
  then
    raise exception 'Cannot assign a unit owned by a different account to this maintenance request'
      using errcode = '42501';
  end if;

  if new.tenant_id is distinct from old.tenant_id
     and not exists (
       select 1 from public.tenants t
       where t.id = new.tenant_id
         and t.owner_user_id = new.owner_user_id
     )
  then
    raise exception 'Cannot assign a tenant owned by a different account to this maintenance request'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

comment on function public.reject_cross_owner_maintenance_fk() is
  'BEFORE UPDATE guard on maintenance_requests: a changed unit_id or tenant_id must belong to the request''s owner. Trigger-only.';

revoke all on function public.reject_cross_owner_maintenance_fk() from public, anon, authenticated;

drop trigger if exists reject_cross_owner_maintenance_fk_before_update on public.maintenance_requests;
create trigger reject_cross_owner_maintenance_fk_before_update
  before update on public.maintenance_requests
  for each row
  execute function public.reject_cross_owner_maintenance_fk();
