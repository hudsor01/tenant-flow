-- =============================================================================
-- Phase 66.4 review cycle 34: every scheduled-job failure of this phase alerts
-- =============================================================================
-- Two gaps in M22 (20261212232015):
--
-- 1. notify_critical_error forwarded the system's STORAGE_CLEANUP_STALLED
--    report to the admins, but not RECURRING_EXPENSE_FAILURE, the row
--    generate_recurring_expenses writes (user_id NULL, once a run) when it
--    skips a rule. A rule failing every night reached no one while the
--    owner's entries stopped. Both system codes are forwarded now; an
--    owner's row with either code (log_user_error sets user_id) is not.
-- 2. The stall check saw only rows untouched for an hour. A run that claims
--    rows and dies before settling them (a settle error, an instance shut
--    down) stamps last_attempt_at on each claim, so its rows were never
--    reported, never counted an attempt and never parked. A row queued over
--    three hours ago is a stall too: one a run removes is gone within
--    minutes, and one that keeps failing parks within about 100 minutes.
--
-- Both bodies are M22's (production's) with only these changes. No table,
-- grant, policy, index or job changes.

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
      select count(*), min(coalesce(q.last_attempt_at, q.enqueued_at))
        into v_stalled, v_oldest
        from public.storage_object_deletions q
       where q.parked_at is null
         and (coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour'
              or q.enqueued_at < now() - interval '3 hours');

      insert into public.user_errors (error_type, error_code, error_message, context)
      values (
        'application',
        'STORAGE_CLEANUP_STALLED',
        'Storage cleanup is not clearing its queue',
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
  'pg_cron caller for the storage-cleanup Edge Function: first reports a stall (an unparked row in storage_object_deletions whose last claim, or queueing, is over an hour old, or which was queued over three hours ago) to user_errors as STORAGE_CLEANUP_STALLED with user_id NULL, at most once in 24 hours (counting only its own reports), with counts and times only; a failed report raises a WARNING and the request still goes out. Then POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret> and a 5 s timeout, so pg_net''s worker is not held by a run; a run cut short spends no attempt (a claim counts none). The function compares that Bearer with its own STORAGE_CLEANUP_INVOKE_SECRET, so the two values must match. Returns without a request while the url or the secret is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;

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
  -- day) and recurring rules a run skipped (generate_recurring_expenses,
  -- once a run). An owner's row with either code is not forwarded.
  IF NEW.error_type = 'authorization' OR recent_count > 10
     OR (NEW.user_id IS NULL
         AND NEW.error_code IN ('STORAGE_CLEANUP_STALLED', 'RECURRING_EXPENSE_FAILURE')) THEN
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
