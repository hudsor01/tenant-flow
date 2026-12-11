-- =============================================================================
-- Phase 66.4 review cycle 15: the storage-cleanup caller waits for the run
-- =============================================================================
-- invoke_storage_cleanup (pg_cron, every 10 minutes) POSTed with a 5 s
-- pg_net timeout, while one storage-cleanup run claims for up to 60 s
-- (TIME_BUDGET_MS) and finishes the round it started. A claim counts an
-- attempt; if the caller hanging up ended the run, rows claimed after it
-- were never settled and spent an attempt each, so a row could reach the
-- parking cap without ten real remove failures. The caller now waits
-- 150 s, the Edge Function's wall-clock limit, so it never hangs up first.
-- The body is production's (20261209024337) with only the timeout changed.
-- No table, grant, policy or job changes.

create or replace function public.invoke_storage_cleanup()
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_url    text;
  v_secret text;
begin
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

  -- The run's whole wall-clock limit: the caller never hangs up first.
  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 150000
  );
end;
$function$;

comment on function public.invoke_storage_cleanup() is
  'pg_cron caller for the storage-cleanup Edge Function: POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret>, waiting up to 150 s (the function''s wall-clock limit) so a run is never cut off by its caller. Returns without a request while either is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;
