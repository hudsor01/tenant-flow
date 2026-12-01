-- =============================================================================
-- Record each lease lifecycle change as an activity row (FIX-02)
-- =============================================================================
-- A lease's timeline could show only what the lease's own columns hold, and a
-- renewal leaves no trace there: renew overwrites end_date in place, and
-- leases.updated_at is maintained by no trigger and no app write. So the
-- timeline showed only "Lease Created", and a termination's moment could only
-- be guessed from end_date.
--
-- Four writers change a lease's status or end date, and an app-side write would
-- catch only the first:
--   - PostgREST updates from the app (renew, terminate, the edit form);
--   - the lease-signature Edge Function (activation on the second signature,
--     and cancel, which returns a pending lease to draft);
--   - the expire_leases() cron (active -> expired).
-- A trigger sees all four. Each change writes one owner-scoped row to
-- public.activity, as log_lease_created_activity() (20260719200224) does for
-- the create:
--
--   activity_type 'leases', entity 'lease' / the lease, created_at now(),
--   title one of the 8 below,
--   description '<property name> . <unit label>' (the separator is
--   chr(183), U+00B7 MIDDLE DOT, so this file stays pure ASCII), the property
--   alone or the unit alone when the other is missing, NULL when neither.
--
-- The description never names whoever rents the unit: these rows also feed the
-- dashboard's Recent Activity, and anonymize_deleted_user already blanks
-- activity descriptions. The unit label ports src/lib/formatters/unit-label.ts:
-- an identifier ("4", "2B", "#12", "B2", "PH-A") reads "Unit 4B"; a name
-- ("Main House") stands bare. The lease's timeline reads these rows by entity
-- (leaseQueries.history) and never shows the description.
--
-- The trigger is AFTER UPDATE with a WHEN clause, not AFTER UPDATE OF
-- lease_status, end_date: WHEN compares the rows as written, after every
-- BEFORE trigger, while an OF trigger fires on the SET list alone. An INSERT
-- writes no row here: the create's own activity row covers it.
--
-- Title precedence, one CASE, first match wins, one row per UPDATE:
--    1. new status 'inactive'                      -> no row (a soft delete)
--    2. draft -> pending_signature                 -> no row (the send is
--       already sent_for_signature_at; "status changed" would misdescribe it)
--    3. -> terminated (from any other status)      -> 'Lease terminated'
--    4. -> expired                                 -> 'Lease expired'
--    5. -> ended                                   -> 'Lease ended'
--    6. -> active from active, expired, ended or terminated, with a non-null
--       new end_date later than the old one (or the old one null)
--                                                  -> 'Lease renewed'
--    7. -> active from any other status            -> 'Lease activated'
--    8. pending_signature -> draft                 -> 'Signature request cancelled'
--    9. end_date changed, status not covered above -> 'Lease end date changed'
--   10. anything else (a hand-set status)          -> 'Lease status changed'
-- The app's LEASE_LIFECYCLE_TITLES (src/hooks/api/query-keys/
-- lease-history-mapper.ts) holds the same 8 titles; lease-lifecycle-activity-
-- parity.test.ts reads this file by its name suffix and fails if they drift.
--
-- No backfill: past renewals and terminations were never recorded.
--
-- SECURITY DEFINER, so the row is written whoever updates the lease (an owner
-- session under RLS, service_role from the Edge Function, the cron's role)
-- and never depends on the caller's grants or activity policies; search_path
-- pinned, and EXECUTE revoked from public, anon and authenticated, as for the
-- other activity triggers (20260720015620). A function returning trigger is not
-- callable through PostgREST.
--
-- The orphan public.log_lease_signature_activity() is dropped. Production has
-- had no trigger on it and no caller (verified read-only 2026-11-30). The
-- timeline derives Owner Signed and Tenant Signed from owner_signed_at and
-- tenant_signed_at (a status can be hand-set; the signature columns are guarded
-- by reject_signature_audit_tampering), and activation is now recorded by this
-- trigger, so wiring the orphan in would add a second, redundant signature
-- writer and new dashboard rows outside this phase. Dropping it means no second
-- writer can ever be wired by accident.
-- 20261110123049_reconcile_public_functions_with_production.sql pins the
-- function's md5 as of 2026-11-02 for replay; it runs before this file, so the
-- replay is unaffected. On the replayed chain the function still has the
-- log_lease_signature trigger 20251223200000 created (no later file drops it;
-- production lost it out of band), so that trigger is dropped first, which
-- makes the chain match production and lets the function drop succeed
-- without CASCADE.

create or replace function public.log_lease_lifecycle_activity()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
declare
  v_title text;
  v_property text;
  v_unit text;
  v_description text;
begin
  v_title := case
    when new.lease_status = 'inactive' then null
    when old.lease_status = 'draft' and new.lease_status = 'pending_signature' then null
    when new.lease_status = 'terminated' and old.lease_status is distinct from 'terminated' then 'Lease terminated'
    when new.lease_status = 'expired' and old.lease_status is distinct from 'expired' then 'Lease expired'
    when new.lease_status = 'ended' and old.lease_status is distinct from 'ended' then 'Lease ended'
    when new.lease_status = 'active'
      and old.lease_status in ('active', 'expired', 'ended', 'terminated')
      and new.end_date is not null
      and (old.end_date is null or new.end_date > old.end_date) then 'Lease renewed'
    when new.lease_status = 'active' and old.lease_status is distinct from 'active' then 'Lease activated'
    when old.lease_status = 'pending_signature' and new.lease_status = 'draft' then 'Signature request cancelled'
    when old.end_date is distinct from new.end_date then 'Lease end date changed'
    else 'Lease status changed'
  end;

  if v_title is null then
    return new;
  end if;

  select p.name, u.unit_number
    into v_property, v_unit
    from units u
    left join properties p on p.id = u.property_id
   where u.id = new.unit_id;

  v_property := nullif(btrim(v_property), '');
  v_unit := nullif(btrim(v_unit), '');
  if v_unit is not null
     and (v_unit ~ '^#?[0-9]'
          or (v_unit ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,5}$'
              and (v_unit ~ '[0-9]' or v_unit = upper(v_unit)))) then
    v_unit := 'Unit ' || v_unit;
  end if;

  if v_property is not null and v_unit is not null then
    v_description := v_property || ' ' || chr(183) || ' ' || v_unit;
  else
    v_description := coalesce(v_property, v_unit);
  end if;

  insert into activity (user_id, activity_type, entity_type, entity_id, title, description, created_at)
  values (new.owner_user_id, 'leases', 'lease', new.id, v_title, v_description, now());

  return new;
end;
$function$;

revoke all on function public.log_lease_lifecycle_activity() from public, anon, authenticated;

drop trigger if exists trg_log_lease_lifecycle_activity on public.leases;
create trigger trg_log_lease_lifecycle_activity
  after update on public.leases
  for each row
  when (old.lease_status is distinct from new.lease_status or old.end_date is distinct from new.end_date)
  execute function public.log_lease_lifecycle_activity();

-- The orphan signature logger (see the header): its replay-only trigger, then
-- the function.
drop trigger if exists log_lease_signature on public.leases;
drop function if exists public.log_lease_signature_activity();
