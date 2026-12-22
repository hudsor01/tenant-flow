-- Undoes maintenance_request_owner_checks: the INSERT policy checks only the
-- unit again, and an UPDATE checks neither.
drop trigger if exists reject_cross_owner_maintenance_fk_before_update on public.maintenance_requests;
drop function if exists public.reject_cross_owner_maintenance_fk();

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
  );
