-- =============================================================================
-- Record each maintenance status change as an activity row (QA B-10)
-- =============================================================================
-- A request's timeline could show only what its own columns hold (created_at,
-- scheduled_date, completed_at), so a change to Assigned or In Progress left no
-- trace, and the page invented a "Work Started" time. Each status change now
-- writes one owner-scoped row to public.activity, as
-- log_maintenance_created_activity() (20260719200224) does for the create:
--
--   activity_type 'maintenance', entity 'maintenance_request' / the request,
--   title 'Maintenance status changed',
--   description '<title> is now <Label>' (maintenance_status_label, 20261129030742).
--
-- The request's timeline reads these rows by entity (maintenanceQueries
-- .statusHistory) and the dashboard's recent activity lists them with the other
-- activity rows, which is why the description names the request.
--
-- The trigger is AFTER UPDATE with a WHEN clause, not AFTER UPDATE OF status:
-- trg_maintenance_request_vendor_rules (BEFORE, 20261113120000) moves a request
-- to assigned or needs_reassignment on an UPDATE that sets only vendor_id, and
-- an `OF status` trigger fires only when the UPDATE's SET list names status, so
-- it would miss exactly those changes. WHEN compares the rows as written,
-- after every BEFORE trigger. An INSERT writes no row here: the create's own
-- activity row covers it.
--
-- No backfill: past changes were never recorded.
--
-- SECURITY DEFINER (activity has no INSERT policy for authenticated; the
-- owner's UPDATE of their request writes the row), search_path pinned, and
-- EXECUTE revoked from public, anon and authenticated, as for the other
-- activity triggers (20260720015620).

create or replace function public.log_maintenance_status_activity()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
begin
  insert into activity (user_id, activity_type, entity_type, entity_id, title, description, created_at)
  values (
    new.owner_user_id,
    'maintenance',
    'maintenance_request',
    new.id,
    'Maintenance status changed',
    coalesce(new.title, '') || ' is now ' || public.maintenance_status_label(new.status),
    now()
  );
  return new;
end;
$function$;

revoke all on function public.log_maintenance_status_activity() from public, anon, authenticated;

drop trigger if exists trg_log_maintenance_status_activity on public.maintenance_requests;
create trigger trg_log_maintenance_status_activity
  after update on public.maintenance_requests
  for each row
  when (old.status is distinct from new.status)
  execute function public.log_maintenance_status_activity();

-- One request's rows, newest first: the timeline's read.
create index if not exists idx_activity_entity_created_at
  on public.activity (entity_type, entity_id, created_at);
