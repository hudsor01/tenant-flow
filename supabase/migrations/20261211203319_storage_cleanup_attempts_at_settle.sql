-- =============================================================================
-- Phase 66.4 review cycle 22: a storage-cleanup attempt is a recorded failure
-- =============================================================================
-- M14 counted an attempt at the CLAIM (attempts + 1) and parked a row at the
-- settle that recorded a failure with attempts >= 10. A run that ended
-- between a claim and its settle (a settle error returning 500 with other
-- buckets' rows still unsettled, the caller hanging up, the wall-clock limit)
-- spent an attempt on every row it claimed and never tried, so a row could be
-- parked after fewer than ten real remove failures. M15 answered one of those
-- paths by having the cron caller wait 150 s for the run, which holds pg_net's
-- worker: pg_net 0.20 finishes every request of a batch before it reads the
-- next, so every pg_net request queued behind a long run (maintenance and
-- critical-error notifications among them) waited for it.
--
-- Now attempts counts recorded failures only:
--   1. claim_storage_object_deletions stamps last_attempt_at alone (the
--      5-minute lease), never attempts. It takes rows by attempts, then
--      last_attempt_at (never claimed first), then id: a row whose runs keep
--      ending before its settle moves behind the rows not yet tried, as the
--      claim-time count used to move it.
--   2. settle_storage_object_deletions adds one attempt to each p_failed row
--      not parked yet, then parks each with attempts >= 10, so a row is parked
--      by its tenth recorded failure. A repeated settle of a parked row adds
--      nothing and parks nothing.
--   3. invoke_storage_cleanup goes back to M14's 5 s timeout: the request only
--      starts a run. A run its caller's hang-up cuts short spends no attempt;
--      the rows it claimed are claimed again once their lease is 5 minutes old.
--
-- Each function starts from production's body (M14 for the claim and the
-- settle, M15 for the invoker) with only the lines above changed, and
-- restates its comment, its revoke from PUBLIC, anon and authenticated, and
-- (claim and settle) its grant to service_role. Result types are unchanged.
-- No table, policy, trigger or job changes; the table comment is restated
-- for the new count.
--
-- Production's queue held no row when this was written: no attempts counted
-- the old way carry over.

-- -----------------------------------------------------------------------------
-- 1. Claim
-- -----------------------------------------------------------------------------
create or replace function public.claim_storage_object_deletions(p_limit integer)
returns table(id bigint, bucket_id text, object_path text)
language plpgsql
volatile
security definer
set search_path to ''
as $function$
#variable_conflict use_column
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_limit must be from 1 to 1000, got %', p_limit
      using errcode = '22023';
  end if;

  -- A path a live row of the same owner names again is that row's file now:
  -- never remove it. A queue row whose owner is unknown is kept by any live
  -- row naming its path, and a live documents row with no owner (server
  -- written) keeps any path it names. Each table is read once, for the live
  -- rows that name a queued path (a semi join against the queue), so every
  -- set below is as small as the queue and each IN is an uncorrelated
  -- subquery (a hashed SubPlan): none names the queue row.
  with queued as materialized (
    select k.bucket_id, k.object_path
    from public.storage_object_deletions k
  ),
  live_documents as materialized (
    select d.file_path as object_path, d.owner_user_id::text as owner
    from public.documents d
    where d.file_path in (select k.object_path from queued k
                          where k.bucket_id = 'tenant-documents')
  ),
  live_leases as materialized (
    select l.signed_document_path as object_path, l.owner_user_id::text as owner
    from public.leases l
    where l.signed_document_path in (select k.object_path from queued k
                                     where k.bucket_id = 'tenant-documents')
  ),
  live_photos as materialized (
    select ph.storage_path as object_path, mr.owner_user_id::text as owner
    from public.maintenance_request_photos ph
    join public.maintenance_requests mr on mr.id = ph.maintenance_request_id
    where ph.storage_path in (select k.object_path from queued k
                              where k.bucket_id = 'maintenance-photos')
  )
  delete from public.storage_object_deletions q
  where (q.bucket_id = 'tenant-documents'
         and ((q.object_owner is null
               and (q.object_path in (select ld.object_path from live_documents ld)
                    or q.object_path in (select ll.object_path from live_leases ll)))
              or (q.object_path, q.object_owner) in (select ld.object_path, ld.owner
                                                     from live_documents ld)
              or q.object_path in (select ld.object_path from live_documents ld
                                   where ld.owner is null)
              or (q.object_path, q.object_owner) in (select ll.object_path, ll.owner
                                                     from live_leases ll)))
     or (q.bucket_id = 'maintenance-photos'
         and ((q.object_owner is null
               and q.object_path in (select lp.object_path from live_photos lp))
              or (q.object_path, q.object_owner) in (select lp.object_path, lp.owner
                                                     from live_photos lp)));

  -- A parked row is never taken again; only a settled failure parks one. The
  -- claim leases a row (last_attempt_at) and counts nothing: attempts is the
  -- settle's count of recorded failures.
  return query
  with picked as (
    select q.id
    from public.storage_object_deletions q
    where q.parked_at is null
      and (q.last_attempt_at is null
           or q.last_attempt_at < now() - interval '5 minutes')
    order by q.attempts, q.last_attempt_at nulls first, q.id
    limit p_limit
    for update skip locked
  )
  update public.storage_object_deletions q
  set last_attempt_at = now()
  from picked
  where q.id = picked.id
  returning q.id, q.bucket_id, q.object_path;
end;
$function$;

comment on function public.claim_storage_object_deletions(integer) is
  'storage-cleanup claim: drops each queued path a live row of the queued object''s owner names again (documents.file_path or leases.signed_document_path in tenant-documents, maintenance_request_photos.storage_path by its request''s owner in maintenance-photos; any live row when object_owner is NULL, and any live documents row with no owner; each set read once per call), then takes up to p_limit rows with parked_at NULL not claimed in the last 5 minutes, by attempts, then last_attempt_at (never claimed first), then id (FOR UPDATE SKIP LOCKED), stamps last_attempt_at, and returns id, bucket_id, object_path. It counts no attempt: attempts is the number of failures settle_storage_object_deletions recorded, so a run that ends before its settle spends none. p_limit outside 1..1000 raises 22023. service_role only.';

revoke all on function public.claim_storage_object_deletions(integer) from public, anon, authenticated;
grant execute on function public.claim_storage_object_deletions(integer) to service_role;

-- -----------------------------------------------------------------------------
-- 2. Settle
-- -----------------------------------------------------------------------------
create or replace function public.settle_storage_object_deletions(
  p_done bigint[],
  p_failed bigint[],
  p_error text
)
returns integer
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_parked integer;
begin
  delete from public.storage_object_deletions q
  where q.id = any(coalesce(p_done, '{}'::bigint[]));

  -- Each recorded failure is an attempt; a parked row counts no more.
  update public.storage_object_deletions q
  set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500),
      attempts = q.attempts + case when q.parked_at is null then 1 else 0 end
  where q.id = any(coalesce(p_failed, '{}'::bigint[]));

  -- A row's tenth recorded failure (or a later one) parks it, once.
  update public.storage_object_deletions q
  set parked_at = now()
  where q.id = any(coalesce(p_failed, '{}'::bigint[]))
    and q.attempts >= 10
    and q.parked_at is null;
  get diagnostics v_parked = row_count;

  return v_parked;
end;
$function$;

comment on function public.settle_storage_object_deletions(bigint[], bigint[], text) is
  'storage-cleanup settle: deletes the p_done rows (their files are removed), records p_error (at most 500 characters; a blank one reads storage remove failed) on the p_failed rows, which stay queued, and adds one attempt to each not parked yet (attempts counts recorded failures), parks each p_failed row with attempts >= 10 not parked yet (parked_at = now(): never claimed again), and returns how many rows this call parked. service_role only.';

revoke all on function public.settle_storage_object_deletions(bigint[], bigint[], text) from public, anon, authenticated;
grant execute on function public.settle_storage_object_deletions(bigint[], bigint[], text) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Invoker
-- -----------------------------------------------------------------------------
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
  'pg_cron caller for the storage-cleanup Edge Function: POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret> and a 5 s timeout, so pg_net''s worker is not held by a run; a run cut short spends no attempt (a claim counts none). Returns without a request while either is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. The table comment, for the new count
-- -----------------------------------------------------------------------------
comment on table public.storage_object_deletions is
  'Files to remove from Storage: the path of each deleted documents row (bucket tenant-documents) and maintenance_request_photos row (bucket maintenance-photos), queued by statement-level AFTER DELETE triggers in the deleting transaction with the object''s owner (object_owner; NULL when it could not be shown). The storage-cleanup Edge Function claims rows (claim_storage_object_deletions, which leases them for 5 minutes), removes the files through the Storage API and settles them (settle_storage_object_deletions); a path a live row of the same owner names again (any live row when object_owner is NULL, or a live documents row with no owner) is dropped unremoved. attempts counts the failures a settle recorded; the tenth parks the row (parked_at): never claimed again and kept with its last_error for a person (to retry it, set parked_at = null and attempts = 0). service_role only.';
