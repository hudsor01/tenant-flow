-- Rollback of 20261213164211_lease_created_activity_label.sql: restores the
-- 20260719200224 body (description = null) and drops the label helper. The
-- backfilled descriptions stay; they are correct labels and nothing reads a
-- null there as meaningful.
create or replace function public.log_lease_created_activity()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
begin
  insert into activity (user_id, activity_type, entity_type, entity_id, title, description, created_at)
  values (new.owner_user_id, 'leases', 'lease', new.id, 'Lease created', null, now());
  return new;
end;
$function$;

revoke all on function public.log_lease_created_activity() from public, anon, authenticated;

drop function if exists public.lease_activity_unit_label(uuid);
