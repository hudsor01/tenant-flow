-- =============================================================================
-- Issue #1158: scheduled-job reports, their age, their alerts, their owner
-- =============================================================================
-- Three follow-ups from the phase 66.4 review, each a restated production
-- body with only the change described:
--
-- 1. invoke_storage_cleanup (M23, 20261212234921): the stall report's
--    'oldest' was the earliest of each stalled row's last claim (or
--    queueing), so a row queued hours ago and claimed minutes ago read as
--    minutes old. It reports when the oldest stalled file was queued
--    (oldest_queued) and the latest claim of any (latest_claim).
-- 2. notify_critical_error (M23): check_cron_health writes each failed cron
--    run as a system CRON_FAILURE row, which reached no one. It is now
--    forwarded to the admins, once a day per job (the first failure in 24
--    hours), so a job failing every hour sends one email. Its CRON_FAILURE
--    lookup reads idx_user_errors_cron_failure_dedupe.
-- 3. log_user_error (20260304130000): any signed-in owner could write the
--    scheduled jobs' own codes (CRON_FAILURE, STORAGE_CLEANUP_STALLED,
--    RECURRING_EXPENSE_FAILURE). The system's checks already count and
--    forward only rows with no user; the function now refuses those codes
--    (22023), so an owner's row never carries one.
--
-- No table, grant, policy, index or job changes.

-- -----------------------------------------------------------------------------
-- 1. The stall report's real age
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
  v_stalled      integer;
  v_oldest_queue timestamptz;
  v_latest_claim timestamptz;
begin
  -- A stall: an unparked row whose last claim (or, never claimed, its
  -- queueing) is over an hour old, as six runs have passed without taking
  -- it; or one queued over three hours ago, as a row a run removes is gone
  -- within minutes and one that keeps failing parks within about 100
  -- minutes (ten failed runs), so a row claimed but never settled is one
  -- too.
  -- Reported at most once a day; a report that fails is a warning, never a
  -- stop.
  if exists (
    select 1 from public.storage_object_deletions q
     where q.parked_at is null
       and (coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour'
            or q.enqueued_at < now() - interval '3 hours')
  ) and not exists (
    select 1 from public.user_errors ue
     where ue.error_code = 'STORAGE_CLEANUP_STALLED'
       and ue.user_id is null
       and ue.created_at > now() - interval '24 hours'
  ) then
    begin
      -- When the oldest stalled file was queued, and the latest claim of
      -- any (NULL when none was ever claimed): a file claimed minutes ago
      -- but queued hours ago is a long stall, not a fresh one.
      select count(*), min(q.enqueued_at), max(q.last_attempt_at)
        into v_stalled, v_oldest_queue, v_latest_claim
        from public.storage_object_deletions q
       where q.parked_at is null
         and (coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour'
              or q.enqueued_at < now() - interval '3 hours');

      insert into public.user_errors (error_type, error_code, error_message, context)
      values (
        'application',
        'STORAGE_CLEANUP_STALLED',
        'Storage cleanup is not clearing its queue',
        jsonb_build_object(
          'stalled_rows', v_stalled,
          'oldest_queued', v_oldest_queue,
          'latest_claim', v_latest_claim
        )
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
  'pg_cron caller for the storage-cleanup Edge Function: first reports a stall (an unparked row in storage_object_deletions whose last claim, or queueing, is over an hour old, or which was queued over three hours ago) to user_errors as STORAGE_CLEANUP_STALLED with user_id NULL, at most once in 24 hours (counting only its own reports), with counts and times only (stalled_rows, oldest_queued, latest_claim); a failed report raises a WARNING and the request still goes out. Then POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret> and a 5 s timeout, so pg_net''s worker is not held by a run; a run cut short spends no attempt (a claim counts none). The function compares that Bearer with its own STORAGE_CLEANUP_INVOKE_SECRET, so the two values must match. Returns without a request while the url or the secret is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. A failed cron job reaches the admins, once a day per job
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

  -- The scheduled jobs' own failure reports (user_id NULL): a storage
  -- cleanup that is not clearing its queue (invoke_storage_cleanup, once a
  -- day), recurring rules a run skipped (generate_recurring_expenses, once
  -- a run), and a failed cron job (check_cron_health, one row per failed
  -- run), forwarded once a day per job so an hourly job that keeps failing
  -- sends one email, not 24. An owner's row with any of these codes is not
  -- forwarded (log_user_error refuses them too).
  IF NEW.error_type = 'authorization' OR recent_count > 10
     OR (NEW.user_id IS NULL
         AND NEW.error_code IN ('STORAGE_CLEANUP_STALLED', 'RECURRING_EXPENSE_FAILURE'))
     OR (NEW.user_id IS NULL
         AND NEW.error_code = 'CRON_FAILURE'
         AND NOT EXISTS (
           SELECT 1 FROM public.user_errors ue
            WHERE ue.error_code = 'CRON_FAILURE'
              AND ue.user_id IS NULL
              AND ue.context ->> 'job' = NEW.context ->> 'job'
              AND ue.id <> NEW.id
              AND ue.created_at > NOW() - INTERVAL '24 hours')) THEN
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

-- -----------------------------------------------------------------------------
-- 3. The scheduled jobs' codes are theirs alone
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_user_error(p_error_type text, p_error_code text DEFAULT NULL::text, p_error_message text DEFAULT NULL::text, p_error_stack text DEFAULT NULL::text, p_context jsonb DEFAULT '{}'::jsonb, p_user_agent text DEFAULT NULL::text, p_ip_address inet DEFAULT NULL::inet)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  error_id uuid;
  recent_error_count integer;
BEGIN
  -- The scheduled jobs' own report codes (issue #1158): only the system
  -- writes them, with no user; an owner may not.
  IF p_error_code IN ('CRON_FAILURE', 'STORAGE_CLEANUP_STALLED', 'RECURRING_EXPENSE_FAILURE') THEN
    RAISE EXCEPTION 'error code % is reserved for scheduled jobs', p_error_code
      USING ERRCODE = '22023';
  END IF;

  -- SEC-12: Rate limit to prevent fake alert flooding (10 per minute per user)
  SELECT count(*) INTO recent_error_count
  FROM public.user_errors
  WHERE user_id = (SELECT auth.uid())
    AND created_at > now() - interval '1 minute';

  IF recent_error_count >= 10 THEN
    RAISE EXCEPTION 'Rate limit exceeded: too many errors logged';
  END IF;

  INSERT INTO public.user_errors (
    user_id,
    error_type,
    error_code,
    error_message,
    error_stack,
    context,
    user_agent,
    ip_address
  ) VALUES (
    auth.uid(),
    p_error_type,
    p_error_code,
    COALESCE(p_error_message, 'Unknown error'),
    p_error_stack,
    p_context,
    p_user_agent,
    p_ip_address
  ) RETURNING id INTO error_id;

  RETURN error_id;
END;
$function$;
