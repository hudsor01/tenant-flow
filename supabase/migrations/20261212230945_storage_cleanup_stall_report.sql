-- =============================================================================
-- Phase 66.4 review cycle 32: a stalled storage cleanup is reported
-- =============================================================================
-- The storage-cleanup function now checks its caller against its own
-- STORAGE_CLEANUP_INVOKE_SECRET, which must equal app_config
-- storage_cleanup.secret (the value this caller sends). If the two ever
-- differ, every run is a 401; if the function's secret is unset, every run
-- is a 500 before its claim. Either way no row is claimed, so no attempt is
-- counted, nothing parks and nothing is reported, while deleted files stay
-- in Storage. The same silence follows an undeployed function or a blank
-- storage_cleanup.url while rows are queued.
--
-- invoke_storage_cleanup (pg_cron, every 10 minutes) now reports it: an
-- unparked row no run has claimed for an hour (six runs) is a stall, written
-- to user_errors (error_code STORAGE_CLEANUP_STALLED) at most once a day, as
-- check_cron_health reports a failed job (CRON_FAILURE). The report carries
-- counts and times only, never a path. The check runs before the url and
-- secret checks, so a caller that cannot call is reported too.
--
-- The rest of the body is production's (20261211203319) unchanged. No table,
-- grant, policy or job changes.

create or replace function public.invoke_storage_cleanup()
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_url     text;
  v_secret  text;
  v_stalled integer;
  v_oldest  timestamptz;
begin
  -- An unparked row whose last claim (or, never claimed, its queueing) is
  -- over an hour old: six runs have passed without taking it.
  select count(*), min(coalesce(q.last_attempt_at, q.enqueued_at))
    into v_stalled, v_oldest
    from public.storage_object_deletions q
   where q.parked_at is null
     and coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour';

  if v_stalled > 0 and not exists (
    select 1 from public.user_errors ue
     where ue.error_code = 'STORAGE_CLEANUP_STALLED'
       and ue.created_at > now() - interval '24 hours'
  ) then
    insert into public.user_errors (error_type, error_code, error_message, context)
    values (
      'application',
      'STORAGE_CLEANUP_STALLED',
      'Storage cleanup has not claimed a queued file in over an hour',
      jsonb_build_object('stalled_rows', v_stalled, 'oldest', v_oldest)
    );
  end if;

  select value into v_url    from public.app_config where key = 'storage_cleanup.url';
  select value into v_secret from public.app_config where key = 'storage_cleanup.secret';

  if v_url is null or btrim(v_url) = '' or v_secret is null or btrim(v_secret) = '' then
    return;
  end if;

  -- Parked rows are never claimed: they call for nothing.
  if not exists (select 1 from public.storage_object_deletions q
                 where q.parked_at is null) then
    return;
  end if;

  -- The request only starts a run: a run cut short spends no attempt.
  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 5000
  );
end;
$function$;

comment on function public.invoke_storage_cleanup() is
  'pg_cron caller for the storage-cleanup Edge Function: first reports a stall (an unparked row in storage_object_deletions whose last claim, or queueing, is over an hour old) to user_errors as STORAGE_CLEANUP_STALLED, at most once in 24 hours, with counts and times only; then POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret> and a 5 s timeout, so pg_net''s worker is not held by a run; a run cut short spends no attempt (a claim counts none). The function compares that Bearer with its own STORAGE_CLEANUP_INVOKE_SECRET, so the two values must match. Returns without a request while the url or the secret is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;
