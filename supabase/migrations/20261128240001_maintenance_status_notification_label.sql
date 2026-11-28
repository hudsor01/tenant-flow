-- =============================================================================
-- Maintenance status notifications name the status as the app does (QA B-10)
-- =============================================================================
-- notify_owner_maintenance() wrote a status change as `<title> -> <status>`,
-- the raw column value ("Leaky faucet -> in_progress"). It now reads
-- `<title> is now <Label>` ("Leaky faucet is now In Progress"), the label the
-- app shows for the status (STATUS_CONFIG in
-- src/components/maintenance/detail/maintenance-utils.ts).
--
-- maintenance_status_label(text) holds the one CASE from each value of
-- maintenance_requests_status_check (20260221120000) to its label, so the
-- notification and the status-history activity row
-- (20261128240002_maintenance_status_activity.sql) say a status the same way.
-- A value outside the set reads as written. The labels are checked against
-- STATUS_CONFIG by src/components/maintenance/detail/__tests__/
-- maintenance-status-label-parity.test.ts, which reads this file.
--
-- notify_owner_maintenance() is production's body as read 2026-11-28 with only
-- the status message changed: same title, type, entity and link, same INSERT
-- path. Existing notifications keep the text they were written with (no
-- backfill). CREATE OR REPLACE keeps the function's owner, ACL and trigger
-- (trg_notify_owner_maintenance, AFTER INSERT OR UPDATE); the REVOKE restates
-- production's ACL ({postgres=X/postgres}) and changes nothing there.

create or replace function public.maintenance_status_label(p_status text)
  returns text
  language sql
  immutable
  set search_path = ''
as $function$
  select case p_status
    when 'open' then 'Open'
    when 'assigned' then 'Assigned'
    when 'in_progress' then 'In Progress'
    when 'needs_reassignment' then 'Needs Reassignment'
    when 'on_hold' then 'On Hold'
    when 'completed' then 'Completed'
    when 'cancelled' then 'Cancelled'
    else p_status
  end;
$function$;

revoke all on function public.maintenance_status_label(text) from public, anon, authenticated;

create or replace function public.notify_owner_maintenance()
  returns trigger
  language plpgsql
  security definer
  set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    perform public.create_notification(
      new.owner_user_id,
      'maintenance_created',
      'New maintenance request',
      new.title,
      'maintenance_request',
      new.id,
      '/maintenance/' || new.id::text
    );
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform public.create_notification(
      new.owner_user_id,
      'maintenance_status',
      'Maintenance status changed',
      coalesce(new.title, '') || ' is now ' || public.maintenance_status_label(new.status),
      'maintenance_request',
      new.id,
      '/maintenance/' || new.id::text
    );
  end if;

  return new;
end;
$function$;

revoke all on function public.notify_owner_maintenance() from public, anon, authenticated;
