-- Storage cleanup attempt cap (phase 66.4, PR #1156 review cycle 8). Migration
-- M13, after M11 _storage_cleanup_queue and M12
-- _property_performance_keyset. It replaces two of M11's functions,
-- claim_storage_object_deletions and invoke_storage_cleanup, and rewrites
-- the queue table's comment; it adds no table, column, index or job.
--
-- R. A queued row that can never be removed had no end. The storage-cleanup
--    Edge Function settles a row failed when Storage refuses its remove, or
--    when its name is not a plain relative path (isSafeStorageObjectPath: it
--    is never sent to Storage), and the claim took it again 5 minutes later,
--    every run, for ever. Nothing told a person, and invoke_storage_cleanup
--    returned early only on an EMPTY queue, so one such row kept pg_net
--    POSTing to the function every 10 minutes indefinitely.
--
-- S. A row now has at most 10 attempts:
--
--      1. claim_storage_object_deletions(p_limit) takes only rows with
--         attempts < 10 (and, as before, not attempted in the last 5
--         minutes), stamps attempts + 1 and last_attempt_at as now, and
--         returns a fourth column, final_attempt: true when the stamped
--         attempts reached 10. A row at 10 is PARKED: never claimed again,
--         kept in the table with its last_error for a person to look at.
--         The Edge Function reports every failed row whose final_attempt is
--         true to Sentry once (action storage_cleanup_parked, the bucket and
--         a count, never a path). The return type changes, so the function
--         is dropped and created again (CREATE OR REPLACE cannot change a
--         TABLE result); its comment, ACL and grant to service_role are
--         restated.
--      2. invoke_storage_cleanup() returns without a request unless a
--         CLAIMABLE row exists (attempts < 10), so a queue that holds only
--         parked rows sends nothing. It is otherwise unchanged: same
--         app_config reads, same blank checks, same POST, header and 5 s
--         timeout, same search_path, no client grant.
--
--    To retry a parked row (after fixing what made its remove fail), as
--    postgres or service_role:
--      update public.storage_object_deletions
--      set attempts = 0, last_error = null
--      where id = <id>;
--    The next run claims it (once its last attempt is 5 minutes old). A row
--    whose file should stay is deleted from the queue instead.
--
--    The claim's first statement, which drops each queued path a live row
--    names again, used correlated EXISTS subqueries under OR against
--    documents.file_path, leases.signed_document_path and
--    maintenance_request_photos.storage_path, none of them indexed in
--    production: a correlated subplan scans its table once per queued row.
--    It now tests q.object_path IN an uncorrelated subquery per live-path
--    set, which Postgres plans as a hashed SubPlan: each set is read once per
--    statement into a hash table and each queued row probes it. The
--    semantics are unchanged (a path a live row names again is dropped,
--    whatever its attempts, parked rows included); no index is added to the
--    production tables. Measured on the local replay (Postgres 17.12, the
--    full chain applied from empty) with auto_explain of this statement
--    inside the claim: its filter reads ANY (object_path = (hashed SubPlan
--    N).col1) for N = 1, 2 and 3, over one Seq Scan each of documents,
--    leases and maintenance_request_photos, and no subquery filters on
--    q.object_path. EXPLAINed on the same database with a one-row queue and
--    200000 documents rows added (both in a rolled-back transaction), this
--    form stayed hashed, and M11's planned the photo EXISTS per row
--    (EXISTS(SubPlan 5), Filter: (storage_path = q.object_path)); with a
--    three-row queue M11's was hashed too. Postgres chooses hashed or
--    per-row for such an EXISTS by cost, while an uncorrelated IN is hashed
--    whenever its set fits in hash_mem (past that it is materialized once
--    and the materialized rows are scanned per queued row; the table is
--    still read once).
--
-- Rollout: apply before the storage-cleanup Edge Function is deployed (it is
-- deployed after the merge, bun scripts/deploy-edge-functions.ts
-- storage-cleanup). Its claim parser requires final_attempt, so a function
-- deployed against M11's claim would answer 500 to every non-empty claim and
-- remove nothing (fail closed). Until the URL is set the job returns at once,
-- as under M11.
--
-- After apply: md5(prosrc) of claim_storage_object_deletions and
-- invoke_storage_cleanup against this file;
-- pg_get_function_result('public.claim_storage_object_deletions(integer)'::regprocedure)
-- reads TABLE(id bigint, bucket_id text, object_path text, final_attempt
-- boolean); both functions' ACLs (claim: postgres and service_role EXECUTE
-- only; invoke: postgres only); the table comment; and that the
-- storage-cleanup job is unchanged.
--
-- This file is pure ASCII (the MCP apply decodes \uXXXX escapes).

-- -----------------------------------------------------------------------------
-- 1. The queue's comment
-- -----------------------------------------------------------------------------
comment on table public.storage_object_deletions is
  'Files to remove from Storage: the path of each deleted documents row (bucket tenant-documents) and maintenance_request_photos row (bucket maintenance-photos), queued by statement-level AFTER DELETE triggers in the deleting transaction. The storage-cleanup Edge Function claims rows (claim_storage_object_deletions), removes the files through the Storage API and settles them (settle_storage_object_deletions); a path a live row names again is dropped unremoved. A row is attempted at most 10 times: at attempts = 10 it is parked, never claimed again and kept with its last_error for a person (to retry it, set attempts = 0). service_role only.';

-- -----------------------------------------------------------------------------
-- 2. Claim
-- -----------------------------------------------------------------------------
drop function public.claim_storage_object_deletions(integer);

create function public.claim_storage_object_deletions(p_limit integer)
returns table(id bigint, bucket_id text, object_path text, final_attempt boolean)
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

  -- A path a live row names again is that row's file now: never remove it.
  -- Each live-path set is an uncorrelated subquery (a hashed SubPlan), read
  -- once per statement: none of the three columns is indexed.
  delete from public.storage_object_deletions q
  where (q.bucket_id = 'tenant-documents'
         and (q.object_path in (select d.file_path
                                from public.documents d
                                where d.file_path is not null)
              or q.object_path in (select l.signed_document_path
                                   from public.leases l
                                   where l.signed_document_path is not null)))
     or (q.bucket_id = 'maintenance-photos'
         and q.object_path in (select ph.storage_path
                               from public.maintenance_request_photos ph
                               where ph.storage_path is not null));

  -- A row at 10 attempts is parked: never taken again.
  return query
  with picked as (
    select q.id
    from public.storage_object_deletions q
    where q.attempts < 10
      and (q.last_attempt_at is null
           or q.last_attempt_at < now() - interval '5 minutes')
    order by q.attempts, q.id
    limit p_limit
    for update skip locked
  )
  update public.storage_object_deletions q
  set attempts = q.attempts + 1,
      last_attempt_at = now()
  from picked
  where q.id = picked.id
  returning q.id, q.bucket_id, q.object_path, q.attempts >= 10;
end;
$function$;

comment on function public.claim_storage_object_deletions(integer) is
  'storage-cleanup claim: drops each queued path a live row names again (documents.file_path or leases.signed_document_path in tenant-documents, maintenance_request_photos.storage_path in maintenance-photos; each set read once per call), then takes up to p_limit rows with attempts < 10 not attempted in the last 5 minutes, by attempts then id (FOR UPDATE SKIP LOCKED), stamps attempts + 1 and last_attempt_at, and returns id, bucket_id, object_path and final_attempt (true when the stamped attempts reached 10: the row is parked, never claimed again, until a person sets attempts = 0). p_limit outside 1..1000 raises 22023. service_role only.';

revoke all on function public.claim_storage_object_deletions(integer) from public, anon, authenticated;
grant execute on function public.claim_storage_object_deletions(integer) to service_role;

-- -----------------------------------------------------------------------------
-- 3. The invoker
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

  -- Parked rows (attempts = 10) are never claimed: they call for nothing.
  if not exists (select 1 from public.storage_object_deletions q
                 where q.attempts < 10) then
    return;
  end if;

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
  'pg_cron caller for the storage-cleanup Edge Function: POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret>. Returns without a request while either is NULL or blank, or storage_object_deletions holds no claimable row (attempts < 10; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;
