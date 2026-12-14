-- =============================================================================
-- Phase 66.4 review cycle 33: the storage-cleanup stall report reaches someone
-- =============================================================================
-- M21 (20261212230945) has invoke_storage_cleanup write a
-- STORAGE_CLEANUP_STALLED row to user_errors when a queued file has gone an
-- hour unclaimed. Four things about it are corrected here:
--
-- 1. Only the system's reports count. The once-a-day check skipped the report
--    while any STORAGE_CLEANUP_STALLED row was under 24 hours old, and any
--    signed-in owner can write that code through log_user_error (which sets
--    the caller's user_id). It now counts rows with no user only.
-- 2. A failed report never stops the cleanup. The report ran unguarded ahead
--    of the request, so an error in it (or in the trigger it fires) aborted
--    the call to the function every 10 minutes. It is now in its own block:
--    a failure is a WARNING and the request still goes out.
-- 3. The report is sent on. notify_critical_error forwarded only
--    'authorization' rows and bursts to the n8n critical-error webhook (the
--    admins' email), so a once-a-day 'application' row reached nobody. It now
--    forwards a system STORAGE_CLEANUP_STALLED row (user_id NULL) as well; an
--    owner's row with that code (user_id set) is not forwarded. The rest of
--    its body is production's.
-- 4. The checks are cheap. The stall is found with EXISTS and counted only
--    when there is one, and the daily check reads a partial index of the
--    system's stall reports.
--
-- No table, grant, policy or job changes.

-- -----------------------------------------------------------------------------
-- 1. The index the daily check reads
-- -----------------------------------------------------------------------------
create index user_errors_storage_cleanup_stalled_idx
  on public.user_errors (created_at desc)
  where error_code = 'STORAGE_CLEANUP_STALLED' and user_id is null;

comment on index public.user_errors_storage_cleanup_stalled_idx is
  'invoke_storage_cleanup''s once-a-day check for its own STORAGE_CLEANUP_STALLED reports (user_id NULL).';

-- -----------------------------------------------------------------------------
-- 2. The caller
-- -----------------------------------------------------------------------------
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
  -- over an hour old: six runs have passed without taking it. Reported at
  -- most once a day; a report that fails is a warning, never a stop.
  if exists (
    select 1 from public.storage_object_deletions q
     where q.parked_at is null
       and coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour'
  ) and not exists (
    select 1 from public.user_errors ue
     where ue.error_code = 'STORAGE_CLEANUP_STALLED'
       and ue.user_id is null
       and ue.created_at > now() - interval '24 hours'
  ) then
    begin
      select count(*), min(coalesce(q.last_attempt_at, q.enqueued_at))
        into v_stalled, v_oldest
        from public.storage_object_deletions q
       where q.parked_at is null
         and coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour';

      insert into public.user_errors (error_type, error_code, error_message, context)
      values (
        'application',
        'STORAGE_CLEANUP_STALLED',
        'Storage cleanup has not claimed a queued file in over an hour',
        jsonb_build_object('stalled_rows', v_stalled, 'oldest', v_oldest)
      );
    exception when others then
      raise warning 'invoke_storage_cleanup: the stall report failed (%)', sqlstate;
    end;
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
  'pg_cron caller for the storage-cleanup Edge Function: first reports a stall (an unparked row in storage_object_deletions whose last claim, or queueing, is over an hour old) to user_errors as STORAGE_CLEANUP_STALLED with user_id NULL, at most once in 24 hours (counting only its own reports), with counts and times only; a failed report raises a WARNING and the request still goes out. Then POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret> and a 5 s timeout, so pg_net''s worker is not held by a run; a run cut short spends no attempt (a claim counts none). The function compares that Bearer with its own STORAGE_CLEANUP_INVOKE_SECRET, so the two values must match. Returns without a request while the url or the secret is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. The alert: production's body, forwarding the system's stall report too
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_critical_error()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  recent_count     integer;
  v_webhook_url    text;
  v_webhook_secret text;
  v_payload        jsonb;
  v_admin_emails   text[];
BEGIN
  SELECT COUNT(*) INTO recent_count
  FROM public.user_errors
  WHERE error_message = NEW.error_message
    AND created_at >= NOW() - INTERVAL '5 minutes';

  -- A storage cleanup no run takes from (invoke_storage_cleanup, once a day,
  -- user_id NULL): an owner's row with that code is not forwarded.
  IF NEW.error_type = 'authorization' OR recent_count > 10
     OR (NEW.error_code = 'STORAGE_CLEANUP_STALLED' AND NEW.user_id IS NULL) THEN
    v_payload := jsonb_build_object(
      'error_id',      NEW.id,
      'user_id',       NEW.user_id,
      'error_type',    NEW.error_type,
      'error_message', NEW.error_message,
      'error_count',   recent_count,
      'created_at',    NEW.created_at
    );

    PERFORM pg_notify('critical_error', v_payload::text);

    SELECT value INTO v_webhook_url    FROM public.app_config WHERE key = 'n8n.webhook.critical_error_url';
    SELECT value INTO v_webhook_secret FROM public.app_config WHERE key = 'n8n.webhook.secret';

    IF v_webhook_url IS NOT NULL AND v_webhook_url <> ''
       AND v_webhook_secret IS NOT NULL AND v_webhook_secret <> '' THEN
      -- Critical errors fan out to every active admin.
      SELECT array_agg(email) INTO v_admin_emails
      FROM public.users
      WHERE is_admin = true
        AND status <> 'inactive'
        AND email IS NOT NULL;

      PERFORM net.http_post(
        url     := v_webhook_url,
        body    := jsonb_build_object(
          'type',         'critical_error',
          'table',        'user_errors',
          'admin_emails', COALESCE(v_admin_emails, ARRAY[]::text[]),
          'record',       v_payload
        ),
        headers := jsonb_build_object(
          'Content-Type',  'application/json',
          'Authorization', 'Bearer ' || v_webhook_secret
        ),
        timeout_milliseconds := 5000
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
