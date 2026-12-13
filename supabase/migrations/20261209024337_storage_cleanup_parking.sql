-- Storage cleanup parking (phase 66.4, PR #1156 review cycle 9). Migration
-- M14, after M11 _storage_cleanup_queue, M12 _property_performance_keyset and
-- M13 _storage_cleanup_attempt_cap. It adds two columns to the queue table,
-- replaces M11's two enqueue trigger functions (CREATE OR REPLACE, same
-- signature) and drops and creates again claim_storage_object_deletions and
-- settle_storage_object_deletions (their result types change); it replaces
-- invoke_storage_cleanup and rewrites the table's comment. It adds no table,
-- index, trigger, policy or job.
--
-- R. Two defects in the queue M11 and M13 built.
--
--    1. M13 parked a row at CLAIM time: the claim stamped attempts + 1 and
--       returned final_attempt before any remove was tried. A run that stops
--       between its claim and its settle (a settle RPC error answered 500, a
--       claim parser that throws, a worker that dies after pg_net's 5 s
--       timeout while the run budgets 60 s) still spent an attempt on every
--       row it claimed. A row whose tenth claim was lost that way read
--       attempts = 10, was never claimed again, invoke_storage_cleanup
--       ignored it, and the Edge Function never reported it parked: parked
--       in silence, contradicting "every parked row is reported once".
--    2. The claim dropped any queued path a live row names, whoever owns that
--       row. documents_update_owner lets owner A set file_path on A's own
--       documents row to any string, owner B's path included. When B deletes
--       B's document, the trigger queues B's file correctly, then every claim
--       finds A's row naming the path and drops the queue row: B's file is
--       never removed and keeps counting toward B's storage usage
--       (get_owner_storage_usage sums storage.objects).
--
-- S. Parking is decided at SETTLE, and the queue records whose file it holds.
--
--      1. Two columns on public.storage_object_deletions, both NULL by
--         default:
--           - parked_at timestamptz: set by the settle that records a failure
--             on a row's tenth attempt or later. A parked row is never claimed
--             again and calls for no request.
--           - object_owner text: the object's owner when the row was queued
--             (storage.objects.owner, else owner_id, else
--             storage_object_owner(bucket, name); a blank one reads as NULL),
--             NULL when it could not be shown.
--         Backfill, for any state the queue is in at apply time (production's
--         is empty): a row with attempts >= 10 was parked under M13, so it
--         reads parked_at = now(); every existing row keeps object_owner
--         NULL, which is M11's sweep (any live row naming the path keeps the
--         file).
--      2. enqueue_deleted_document_files() and
--         enqueue_deleted_maintenance_photo_files() store object_owner. They
--         now compute the object's owner for a server actor too (a NULL
--         actor: a server-written document, or a photo deleted by cron, the
--         service role or postgres); the storage_object_owner call stays in
--         its exception block, so it never aborts the delete. Who may queue
--         is unchanged: a server actor is trusted, any other actor must own
--         the object. A path already queued keeps its row (ON CONFLICT DO
--         NOTHING), as before. Everything else is M11's body as written.
--      3. claim_storage_object_deletions(p_limit) returns (id, bucket_id,
--         object_path) again: final_attempt is gone, the Edge Function reports
--         parked rows from the settle's count. It takes rows with parked_at
--         NULL (and, as before, not attempted in the last 5 minutes), by
--         attempts then id (FOR UPDATE SKIP LOCKED), and stamps attempts + 1
--         and last_attempt_at. attempts is no longer capped: a row whose runs
--         keep dying before the settle is claimed every run and its attempts
--         may pass 10, which is harmless; only a recorded failure parks it.
--         Its sweep counts a live row as naming the queued path again only
--         when the live row belongs to the queued object's owner:
--         documents.owner_user_id, leases.owner_user_id, and for a photo its
--         request's maintenance_requests.owner_user_id, each as text against
--         object_owner. Two cases keep M11's rule, a leak rather than a
--         removal: a queue row with object_owner NULL is kept by ANY live row
--         naming its path, and a live documents row with owner_user_id NULL
--         (written by the server: documents_insert_owner and
--         documents_update_owner hold a client row's owner_user_id to
--         auth.uid(), so no client can write one) keeps any queued path it
--         names. leases.owner_user_id and maintenance_requests.owner_user_id
--         are NOT NULL.
--      4. settle_storage_object_deletions(p_done, p_failed, p_error) returns
--         an integer: how many rows THIS call parked. As before it deletes the
--         p_done rows and records the error on the p_failed rows; then each
--         p_failed row with attempts >= 10 and parked_at NULL gets parked_at =
--         now(). A row parked earlier is not counted again. The Edge Function
--         reports a positive count to Sentry once (action
--         storage_cleanup_parked, the bucket and the count, never a path).
--      5. invoke_storage_cleanup() returns without a request unless a row with
--         parked_at NULL exists. It is otherwise M13's invoker.
--
--    claim and settle are dropped and created again (CREATE OR REPLACE cannot
--    change a result type); each restates its comment, its revoke from
--    PUBLIC, anon and authenticated, and its grant to service_role. The
--    enqueue functions and the invoker restate their revokes and keep no
--    client grant.
--
--    To retry a parked row (after fixing what made its remove fail), as
--    postgres or service_role:
--      update public.storage_object_deletions
--      set parked_at = null, attempts = 0, last_error = null
--      where id = <id>;
--    The next run claims it (once its last attempt is 5 minutes old). Leaving
--    attempts as it is gives the row one more attempt: its next recorded
--    failure parks it again. A row whose file should stay is deleted from the
--    queue instead.
--
--    The sweep reads each live table once per statement. Three MATERIALIZED
--    CTEs (live_documents, live_leases, live_photos) take the live rows that
--    name a queued path of their bucket (a semi join against queued, a
--    materialized copy of the queue's paths), so each set is as small as the
--    queue whatever the table's size. The DELETE then tests each set with an
--    uncorrelated IN that names nothing of the queue row, as M13's did:
--    single-column (object_path IN ...) where any owner counts, a row
--    comparison ((object_path, object_owner) IN ...) where the owner must
--    match. Measured on the local replay (Postgres 17.12, the full chain
--    applied from empty) with auto_explain of this statement inside the
--    claim: its filter reads all seven INs as hashed SubPlans 5 to 11 (the
--    row comparisons as ANY (((object_path = (hashed SubPlan N).col1) AND
--    (object_owner = (hashed SubPlan N).col2)))), each over a CTE Scan, and
--    the CTEs read one Seq Scan each of documents, leases and
--    maintenance_request_photos (documents through a Hash Semi Join against
--    the queue). With 200000 documents rows added (paths of a realistic
--    length) and a queue of 1 row and of 1000 rows, all in a rolled-back
--    transaction, the plan kept that shape. A set of EVERY live row, M13's
--    shape, stops being hashed once it outgrows hash_mem: an earlier draft
--    of this file tested (object_path, object_owner) IN all documents rows,
--    and with 200000 documents rows added (short paths) and a one-row queue
--    EXPLAIN showed that set as (SubPlan 3) over a Materialize, scanned per
--    queued row; bounding every set by the queue removes that case. No index
--    is added.
--
-- Rollout: apply before the storage-cleanup Edge Function is deployed (it is
-- deployed after the merge, bun scripts/deploy-edge-functions.ts
-- storage-cleanup). The function deployed from this PR reads the claim's
-- three columns and the settle's integer; against M13's void settle it would
-- answer 500 after its first settle (fail closed). Until the URL is set the
-- job returns at once, as under M11.
--
-- After apply: md5(prosrc) of the five functions against this file
-- (enqueue_deleted_document_files, enqueue_deleted_maintenance_photo_files,
-- claim_storage_object_deletions, settle_storage_object_deletions,
-- invoke_storage_cleanup);
-- pg_get_function_result('public.claim_storage_object_deletions(integer)'::regprocedure)
-- reads TABLE(id bigint, bucket_id text, object_path text) and
-- pg_get_function_result('public.settle_storage_object_deletions(bigint[],bigint[],text)'::regprocedure)
-- reads integer; the ACLs (claim and settle: postgres and service_role
-- EXECUTE only; the enqueue functions and the invoker: postgres only); the two
-- new columns (both nullable, no default); no row with attempts >= 10 and
-- parked_at NULL; the table comment; and that the triggers and the
-- storage-cleanup job are unchanged.
--
-- This file is pure ASCII (the MCP apply decodes \uXXXX escapes).

-- -----------------------------------------------------------------------------
-- 1. The queue: two columns, the backfill and the comment
-- -----------------------------------------------------------------------------
alter table public.storage_object_deletions
  add column parked_at timestamptz,
  add column object_owner text;

-- Rows M13 parked (attempts = 10) stay parked.
update public.storage_object_deletions q
set parked_at = now()
where q.attempts >= 10
  and q.parked_at is null;

comment on table public.storage_object_deletions is
  'Files to remove from Storage: the path of each deleted documents row (bucket tenant-documents) and maintenance_request_photos row (bucket maintenance-photos), queued by statement-level AFTER DELETE triggers in the deleting transaction with the object''s owner (object_owner; NULL when it could not be shown). The storage-cleanup Edge Function claims rows (claim_storage_object_deletions), removes the files through the Storage API and settles them (settle_storage_object_deletions); a path a live row of the same owner names again (any live row when object_owner is NULL, or a live documents row with no owner) is dropped unremoved. A row whose remove fails on its tenth attempt or later is parked (parked_at set by the settle): never claimed again and kept with its last_error for a person (to retry it, set parked_at = null and attempts = 0). service_role only.';

-- -----------------------------------------------------------------------------
-- 2. Deleted rows queue their files, with the object's owner
-- -----------------------------------------------------------------------------
create or replace function public.enqueue_deleted_document_files()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r       record;
  v_owner text;
begin
  for r in
    select distinct d.owner_user_id as actor, o.name, o.owner, o.owner_id
    from deleted_documents d
    join storage.objects o
      on o.bucket_id = 'tenant-documents'
     and o.name = d.file_path
    where d.file_path is not null
      and btrim(d.file_path) <> ''
  loop
    -- The object's owner, for every actor: the queue records it.
    v_owner := coalesce(r.owner::text, r.owner_id);
    if v_owner is null then
      begin
        v_owner := public.storage_object_owner('tenant-documents', r.name)::text;
      exception when others then
        v_owner := null;
      end;
    end if;
    -- A server actor (a legacy or server-written row) is trusted.
    if r.actor is not null then
      -- Unprovable or another owner's: left in place, never removed.
      continue when v_owner is null or v_owner <> r.actor::text;
    end if;
    insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
    values ('tenant-documents', r.name, nullif(btrim(v_owner), ''))
    on conflict (bucket_id, object_path) do nothing;
  end loop;
  return null;
end;
$function$;

comment on function public.enqueue_deleted_document_files() is
  'AFTER DELETE ... FOR EACH STATEMENT on documents: queues the file of a deleted row in storage_object_deletions (bucket tenant-documents) with its owner (object_owner: storage.objects.owner, else owner_id, else storage_object_owner of the path; NULL when none shows one) only when its object exists in storage.objects and the row''s owner_user_id owns it, or owner_user_id is NULL (a server-written row, trusted). An object whose owner cannot be shown to be a non-NULL actor is not queued: a leak, never another owner''s file removed. Paths already queued keep their row. Not executable by any client role.';

revoke all on function public.enqueue_deleted_document_files() from public, anon, authenticated;

create or replace function public.enqueue_deleted_maintenance_photo_files()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  r       record;
  v_owner text;
begin
  for r in
    select distinct o.name, o.owner, o.owner_id
    from deleted_photos p
    join storage.objects o
      on o.bucket_id = 'maintenance-photos'
     and o.name = p.storage_path
    where p.storage_path is not null
      and btrim(p.storage_path) <> ''
  loop
    -- The object's owner, for every actor: the queue records it.
    v_owner := coalesce(r.owner::text, r.owner_id);
    if v_owner is null then
      begin
        v_owner := public.storage_object_owner('maintenance-photos', r.name)::text;
      exception when others then
        v_owner := null;
      end;
    end if;
    -- A server session (cron, the service role, postgres) is trusted.
    if v_actor is not null then
      -- Unprovable or another owner's: left in place, never removed.
      continue when v_owner is null or v_owner <> v_actor::text;
    end if;
    insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
    values ('maintenance-photos', r.name, nullif(btrim(v_owner), ''))
    on conflict (bucket_id, object_path) do nothing;
  end loop;
  return null;
end;
$function$;

comment on function public.enqueue_deleted_maintenance_photo_files() is
  'AFTER DELETE ... FOR EACH STATEMENT on maintenance_request_photos: queues the file of a deleted row in storage_object_deletions (bucket maintenance-photos) with its owner (object_owner: storage.objects.owner, else owner_id, else storage_object_owner of the path; NULL when none shows one) only when its object exists in storage.objects and the deleting session''s auth.uid() owns it, or the session has no user (cron, service role, postgres: trusted). An object whose owner cannot be shown to be a non-NULL actor is not queued: a leak, never another owner''s file removed. Paths already queued keep their row. Not executable by any client role.';

revoke all on function public.enqueue_deleted_maintenance_photo_files() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Claim
-- -----------------------------------------------------------------------------
drop function public.claim_storage_object_deletions(integer);

create function public.claim_storage_object_deletions(p_limit integer)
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

  -- A parked row is never taken again; only a settled failure parks one.
  return query
  with picked as (
    select q.id
    from public.storage_object_deletions q
    where q.parked_at is null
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
  returning q.id, q.bucket_id, q.object_path;
end;
$function$;

comment on function public.claim_storage_object_deletions(integer) is
  'storage-cleanup claim: drops each queued path a live row of the queued object''s owner names again (documents.file_path or leases.signed_document_path in tenant-documents, maintenance_request_photos.storage_path by its request''s owner in maintenance-photos; any live row when object_owner is NULL, and any live documents row with no owner; each set read once per call), then takes up to p_limit rows with parked_at NULL not attempted in the last 5 minutes, by attempts then id (FOR UPDATE SKIP LOCKED), stamps attempts + 1 and last_attempt_at, and returns id, bucket_id, object_path. attempts is not capped: only settle_storage_object_deletions parks a row. p_limit outside 1..1000 raises 22023. service_role only.';

revoke all on function public.claim_storage_object_deletions(integer) from public, anon, authenticated;
grant execute on function public.claim_storage_object_deletions(integer) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Settle
-- -----------------------------------------------------------------------------
drop function public.settle_storage_object_deletions(bigint[], bigint[], text);

create function public.settle_storage_object_deletions(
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

  update public.storage_object_deletions q
  set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500)
  where q.id = any(coalesce(p_failed, '{}'::bigint[]));

  -- A failure recorded on a row's tenth attempt or later parks it, once.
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
  'storage-cleanup settle: deletes the p_done rows (their files are removed), records p_error (at most 500 characters; a blank one reads storage remove failed) on the p_failed rows, which stay queued, parks each p_failed row with attempts >= 10 not parked yet (parked_at = now(): never claimed again), and returns how many rows this call parked. service_role only.';

revoke all on function public.settle_storage_object_deletions(bigint[], bigint[], text) from public, anon, authenticated;
grant execute on function public.settle_storage_object_deletions(bigint[], bigint[], text) to service_role;

-- -----------------------------------------------------------------------------
-- 5. The invoker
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
  'pg_cron caller for the storage-cleanup Edge Function: POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret>. Returns without a request while either is NULL or blank, or storage_object_deletions holds no unparked row (parked_at NULL; parked rows call for nothing). Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;
