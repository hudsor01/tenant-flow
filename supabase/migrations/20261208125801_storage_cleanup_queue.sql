-- Storage cleanup queue (phase 66.4, PR #1156 review cycle 8). Migration
-- M11, after M1 _expenses_any_property_cost through M10
-- _expense_refusal_hints. It changes none of those files and replaces no
-- function: everything here is new.
--
-- R. Nothing on the server ever removed the file of a deleted row. Postgres
--    refuses a DELETE on storage.objects (storage.protect_delete), so only
--    the Storage API removes a file, and the nightly cleanup_orphan_documents
--    (04:00 UTC) deletes documents rows, never their files. The maintenance
--    request delete worked around it from the browser: it removed the
--    request's photos, documents and receipts through the Storage API, then
--    dropped their documents rows, then the request. If the request delete
--    then failed, its files were already gone; a path it skipped, or one
--    Storage silently refused under RLS, leaked with its documents row
--    dropped, and the owner's storage usage (get_owner_storage_usage, which
--    sums storage.objects) kept counting it.
--
--    The server now removes them, for the two tables whose rows name a file
--    (documents and maintenance_request_photos; the owner's decision):
--
--      1. public.storage_object_deletions: one row per file to remove, by
--         bucket and path (unique). service_role only: RLS on with no
--         policy, every grant revoked from anon and authenticated.
--      2. Statement-level AFTER DELETE triggers with transition tables queue
--         the file of a deleted row: documents.file_path in
--         'tenant-documents', maintenance_request_photos.storage_path in
--         'maintenance-photos'. A path already queued stays queued once.
--         The path is client-written: documents' INSERT and UPDATE policies
--         check only owner_user_id, and a photo's INSERT only that the
--         request is the owner's, so owner A can write a row naming owner
--         B's object and delete it. The drainer removes with the service
--         role, past every Storage policy, so the queue never trusts the
--         path. In the deleting transaction, a path is queued only when
--           - its object exists (storage.objects, the bucket and the exact
--             name): a missing object needs no removal, and only names of
--             objects that exist ever reach the drainer; and
--           - the deleting actor owns it, or the actor is the server. The
--             actor: for a document, the deleted row's owner_user_id (RLS
--             holds it to auth.uid() on every client insert and update;
--             NULL only on legacy or server-written rows, which are
--             trusted); for a photo, auth.uid() of the deleting session
--             (NULL for cron, the service role and postgres: trusted). The
--             object's owner: storage.objects.owner, else owner_id (text,
--             compared as text), else, when both are NULL,
--             public.storage_object_owner(bucket, name), which derives it
--             from the path's parent row and is NULL once that row is gone
--             (or when the path does not parse).
--         An object whose owner cannot be shown to be a non-NULL actor is
--         NOT queued: that leaves a file behind (a leak), never removes
--         another owner's. The claim's live-row check (4) stays as a
--         second barrier.
--      3. Statement-level AFTER DELETE triggers on maintenance_requests and
--         expenses delete the documents rows of the deleted parents
--         (entity_type 'maintenance_request' and 'expense'), so their files
--         queue in the same transaction as the delete. A request's delete
--         cascades its expenses and photos; the cascaded expense delete
--         fires the expenses trigger, so the receipts go too. A rolled-back
--         delete queues nothing. cleanup_orphan_documents keeps its branches
--         for these entity types: they now find nothing, and a documents row
--         it still drops queues its file the same way.
--      4. claim_storage_object_deletions(p_limit): first drops each queued
--         path a live row names again (it is that row's file now:
--         documents.file_path or leases.signed_document_path for
--         'tenant-documents', the signed lease PDF living there too;
--         maintenance_request_photos.storage_path for 'maintenance-photos'),
--         then takes up to p_limit rows by attempts, id (FOR UPDATE SKIP
--         LOCKED), stamps attempts + 1 and last_attempt_at, and returns them.
--         A row attempted in the last 5 minutes is not taken again, so a
--         failed batch is not retried by the same run, nor by a run that
--         overlaps it. p_limit outside 1..1000 is refused with 22023.
--         report_runs.file_path is not checked: no code writes it, it has no
--         row, and no bucket is known for it.
--      5. settle_storage_object_deletions(p_done, p_failed, p_error): deletes
--         the removed rows, records the error (at most 500 characters) on the
--         failed ones, which stay queued for the next run.
--      6. invoke_storage_cleanup(): the pg_cron caller, on the model of
--         invoke_send_lease_reminders. It returns without a request while
--         app_config 'storage_cleanup.url' or 'storage_cleanup.secret' is
--         NULL or blank, or the queue is empty; else it POSTs to the URL with
--         'Authorization: Bearer <secret>' (pg_net, 5 s timeout).
--      7. app_config rows: 'storage_cleanup.secret', generated here
--         (gen_random_bytes; it never appears in a file, a log or an Edge
--         secret: the storage-cleanup Edge Function reads it from this table
--         to check the Bearer), and 'storage_cleanup.url', '' until the
--         function is deployed.
--      8. A pg_cron job 'storage-cleanup' every 10 minutes, at :02, :12, ...,
--         :52, a slot no other job uses.
--
--    The storage-cleanup Edge Function claims 1000 rows at a time, removes
--    them through the Storage API with the service role (a path that is
--    already gone is no error), settles each batch, and stops when a claim
--    returns fewer than 1000 rows or its round and time budgets run out.
--
--    Every function is SECURITY DEFINER with a pinned search_path. The
--    trigger functions and the invoker get no client grant; claim and
--    settle are executable by service_role only.
--
-- Rollout: apply, deploy the storage-cleanup Edge Function (bun
-- scripts/deploy-edge-functions.ts storage-cleanup), then set the URL by
-- hand:
--   update public.app_config
--   set value = 'https://bshjmbshupiibfiewpxb.supabase.co/functions/v1/storage-cleanup',
--       updated_at = now()
--   where key = 'storage_cleanup.url';
-- Until then the job runs and returns at once; paths queue and wait. Only
-- objects that exist and belong to the deleting actor (or a server actor)
-- are queued (2), so the drainer's service-role remove reaches no other
-- owner's file whatever path a client wrote into a row. The
-- client that deletes a request with its DELETE alone ships in the same PR;
-- main's client already deletes it that way (the files-first delete never
-- reached main), so from the apply on, a request deleted from main also
-- drops its documents and queues its files. The document and photo deletes
-- of both clients still remove the file themselves after the row; its queued
-- path is then removed again, which is no error for a missing path.
--
-- After apply: the table's and functions' ACLs, md5(prosrc) of the six
-- functions against this file, the four triggers, the job, both app_config
-- keys present (never print the secret's value), and that postgres (the
-- trigger functions' owner) can SELECT storage.objects.
--
-- This file is pure ASCII (the MCP apply decodes \uXXXX escapes).

-- -----------------------------------------------------------------------------
-- 1. The queue
-- -----------------------------------------------------------------------------
create table public.storage_object_deletions (
  id bigint generated always as identity primary key,
  bucket_id text not null,
  object_path text not null,
  enqueued_at timestamptz not null default now(),
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  last_error text,
  constraint storage_object_deletions_bucket_id_check
    check (bucket_id in ('tenant-documents', 'maintenance-photos')),
  constraint storage_object_deletions_object_path_check
    check (btrim(object_path) <> ''),
  constraint storage_object_deletions_attempts_check check (attempts >= 0),
  constraint storage_object_deletions_bucket_id_object_path_key
    unique (bucket_id, object_path)
);

-- The claim's order.
create index storage_object_deletions_attempts_id_idx
  on public.storage_object_deletions (attempts, id);

comment on table public.storage_object_deletions is
  'Files to remove from Storage: the path of each deleted documents row (bucket tenant-documents) and maintenance_request_photos row (bucket maintenance-photos), queued by statement-level AFTER DELETE triggers in the deleting transaction. The storage-cleanup Edge Function claims rows (claim_storage_object_deletions), removes the files through the Storage API and settles them (settle_storage_object_deletions); a path a live row names again is dropped unremoved. service_role only.';

alter table public.storage_object_deletions enable row level security;

-- New public tables auto-grant anon and authenticated; this one is
-- service_role only. RLS with no policy is the second barrier.
revoke all on table public.storage_object_deletions from public, anon, authenticated;
revoke all on sequence public.storage_object_deletions_id_seq from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Deleted rows queue their files
-- -----------------------------------------------------------------------------
-- The two enqueue functions run as their owner (postgres, which reads
-- storage.objects past RLS) and queue a path only when its object exists and
-- belongs to the deleting actor, or the actor is the server (see 2 above).
-- storage_object_owner is called only when the object records no owner, and
-- a path it cannot parse counts as an unprovable owner (not queued) rather
-- than aborting the delete.
create function public.enqueue_deleted_document_files()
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
    -- A server actor (a legacy or server-written row) is trusted.
    if r.actor is not null then
      v_owner := coalesce(r.owner::text, r.owner_id);
      if v_owner is null then
        begin
          v_owner := public.storage_object_owner('tenant-documents', r.name)::text;
        exception when others then
          v_owner := null;
        end;
      end if;
      -- Unprovable or another owner's: left in place, never removed.
      continue when v_owner is null or v_owner <> r.actor::text;
    end if;
    insert into public.storage_object_deletions (bucket_id, object_path)
    values ('tenant-documents', r.name)
    on conflict (bucket_id, object_path) do nothing;
  end loop;
  return null;
end;
$function$;

comment on function public.enqueue_deleted_document_files() is
  'AFTER DELETE ... FOR EACH STATEMENT on documents: queues the file of a deleted row in storage_object_deletions (bucket tenant-documents) only when its object exists in storage.objects and the row''s owner_user_id owns it (storage.objects.owner, else owner_id, else storage_object_owner of the path), or owner_user_id is NULL (a server-written row, trusted). An object whose owner cannot be shown is not queued: a leak, never another owner''s file removed. Paths already queued stay queued once. Not executable by any client role.';

revoke all on function public.enqueue_deleted_document_files() from public, anon, authenticated;

create trigger trg_documents_enqueue_deleted_files
  after delete on public.documents
  referencing old table as deleted_documents
  for each statement
  execute function public.enqueue_deleted_document_files();

create function public.enqueue_deleted_maintenance_photo_files()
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
    -- A server session (cron, the service role, postgres) is trusted.
    if v_actor is not null then
      v_owner := coalesce(r.owner::text, r.owner_id);
      if v_owner is null then
        begin
          v_owner := public.storage_object_owner('maintenance-photos', r.name)::text;
        exception when others then
          v_owner := null;
        end;
      end if;
      -- Unprovable or another owner's: left in place, never removed.
      continue when v_owner is null or v_owner <> v_actor::text;
    end if;
    insert into public.storage_object_deletions (bucket_id, object_path)
    values ('maintenance-photos', r.name)
    on conflict (bucket_id, object_path) do nothing;
  end loop;
  return null;
end;
$function$;

comment on function public.enqueue_deleted_maintenance_photo_files() is
  'AFTER DELETE ... FOR EACH STATEMENT on maintenance_request_photos: queues the file of a deleted row in storage_object_deletions (bucket maintenance-photos) only when its object exists in storage.objects and the deleting session''s auth.uid() owns it (storage.objects.owner, else owner_id, else storage_object_owner of the path), or the session has no user (cron, service role, postgres: trusted). An object whose owner cannot be shown is not queued: a leak, never another owner''s file removed. Paths already queued stay queued once. Not executable by any client role.';

revoke all on function public.enqueue_deleted_maintenance_photo_files() from public, anon, authenticated;

create trigger trg_maintenance_request_photos_enqueue_deleted_files
  after delete on public.maintenance_request_photos
  referencing old table as deleted_photos
  for each statement
  execute function public.enqueue_deleted_maintenance_photo_files();

-- -----------------------------------------------------------------------------
-- 3. Deleted parents drop their documents
-- -----------------------------------------------------------------------------
-- One function for both parents: the trigger names the documents'
-- entity_type in its argument. SECURITY DEFINER, so the delete reaches every
-- documents row of the parent whatever the deleting role's RLS shows, and
-- protect_signed_lease_document (BEFORE DELETE, lease documents only) admits
-- it as postgres.
create function public.delete_documents_of_deleted_parents()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_entity_type text := tg_argv[0];
begin
  if v_entity_type is null
     or v_entity_type not in ('maintenance_request', 'expense') then
    raise exception 'delete_documents_of_deleted_parents: unsupported entity type %', v_entity_type
      using errcode = '22023';
  end if;

  delete from public.documents d
  using deleted_parents p
  where d.entity_type = v_entity_type
    and d.entity_id = p.id;
  return null;
end;
$function$;

comment on function public.delete_documents_of_deleted_parents() is
  'AFTER DELETE ... FOR EACH STATEMENT on maintenance_requests (argument maintenance_request) and expenses (argument expense): deletes the documents rows of the deleted parents, so their files queue in storage_object_deletions in the same transaction. Any other argument raises 22023. Not executable by any client role.';

revoke all on function public.delete_documents_of_deleted_parents() from public, anon, authenticated;

create trigger trg_maintenance_requests_delete_documents
  after delete on public.maintenance_requests
  referencing old table as deleted_parents
  for each statement
  execute function public.delete_documents_of_deleted_parents('maintenance_request');

create trigger trg_expenses_delete_documents
  after delete on public.expenses
  referencing old table as deleted_parents
  for each statement
  execute function public.delete_documents_of_deleted_parents('expense');

-- -----------------------------------------------------------------------------
-- 4. Claim
-- -----------------------------------------------------------------------------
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

  -- A path a live row names again is that row's file now: never remove it.
  delete from public.storage_object_deletions q
  where (q.bucket_id = 'tenant-documents'
         and (exists (select 1 from public.documents d
                      where d.file_path = q.object_path)
              or exists (select 1 from public.leases l
                         where l.signed_document_path = q.object_path)))
     or (q.bucket_id = 'maintenance-photos'
         and exists (select 1 from public.maintenance_request_photos ph
                     where ph.storage_path = q.object_path));

  return query
  with picked as (
    select q.id
    from public.storage_object_deletions q
    where q.last_attempt_at is null
       or q.last_attempt_at < now() - interval '5 minutes'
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
  'storage-cleanup claim: drops each queued path a live row names again (documents.file_path or leases.signed_document_path in tenant-documents, maintenance_request_photos.storage_path in maintenance-photos), then takes up to p_limit rows not attempted in the last 5 minutes, by attempts then id (FOR UPDATE SKIP LOCKED), stamps attempts + 1 and last_attempt_at, and returns id, bucket_id, object_path. p_limit outside 1..1000 raises 22023. service_role only.';

revoke all on function public.claim_storage_object_deletions(integer) from public, anon, authenticated;
grant execute on function public.claim_storage_object_deletions(integer) to service_role;

-- -----------------------------------------------------------------------------
-- 5. Settle
-- -----------------------------------------------------------------------------
create function public.settle_storage_object_deletions(
  p_done bigint[],
  p_failed bigint[],
  p_error text
)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $function$
begin
  delete from public.storage_object_deletions q
  where q.id = any(coalesce(p_done, '{}'::bigint[]));

  update public.storage_object_deletions q
  set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500)
  where q.id = any(coalesce(p_failed, '{}'::bigint[]));
end;
$function$;

comment on function public.settle_storage_object_deletions(bigint[], bigint[], text) is
  'storage-cleanup settle: deletes the p_done rows (their files are removed) and records p_error (at most 500 characters; a blank one reads storage remove failed) on the p_failed rows, which stay queued. service_role only.';

revoke all on function public.settle_storage_object_deletions(bigint[], bigint[], text) from public, anon, authenticated;
grant execute on function public.settle_storage_object_deletions(bigint[], bigint[], text) to service_role;

-- -----------------------------------------------------------------------------
-- 6. The invoker
-- -----------------------------------------------------------------------------
create function public.invoke_storage_cleanup()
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

  if not exists (select 1 from public.storage_object_deletions) then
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
  'pg_cron caller for the storage-cleanup Edge Function: POSTs to app_config storage_cleanup.url with Bearer <app_config storage_cleanup.secret>. Returns without a request while either is NULL or blank, or storage_object_deletions is empty. Not executable by any client role.';

revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. Config. The secret is generated here and never leaves the database
--    except in the invoker's Authorization header.
-- -----------------------------------------------------------------------------
insert into public.app_config (key, value)
values
  ('storage_cleanup.secret', encode(extensions.gen_random_bytes(32), 'hex')),
  ('storage_cleanup.url', '')
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- 8. The job: every 10 minutes at :02, :12, ..., :52 (no other job runs at
--    those minutes). A named function call only.
-- -----------------------------------------------------------------------------
select cron.unschedule('storage-cleanup') where exists (
  select 1 from cron.job where jobname = 'storage-cleanup'
);

select cron.schedule(
  'storage-cleanup',
  '2-59/10 * * * *',
  $$select public.invoke_storage_cleanup()$$
);
