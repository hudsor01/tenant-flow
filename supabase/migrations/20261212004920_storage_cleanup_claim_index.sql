-- =============================================================================
-- Phase 66.4 review cycle 25: an index for the claim's order
-- =============================================================================
-- claim_storage_object_deletions (M16, 20261211203319) takes rows with
-- parked_at NULL by attempts, then last_attempt_at (never claimed first),
-- then id. The queue's one index was M11's (attempts, id), named for the
-- claim's old order and covering parked rows the claim never takes. This
-- replaces it with a partial index on the claim's order over the rows it can
-- take, which invoke_storage_cleanup's "any unparked row" check reads too.
-- No function, grant, policy or job changes.

drop index if exists public.storage_object_deletions_attempts_id_idx;

create index storage_object_deletions_claim_idx
  on public.storage_object_deletions (attempts, last_attempt_at nulls first, id)
  where parked_at is null;

comment on index public.storage_object_deletions_claim_idx is
  'The order claim_storage_object_deletions takes rows in (attempts, then last_attempt_at with never claimed first, then id), over the rows it can take (parked_at NULL).';
