-- Phase 66.5 (D-20, D-26): the record of every late-rent notice email, and the
-- paywall event for it.
--
-- tenant_notices: send-tenant-notice (service role) inserts one row per send
-- attempt as pending, then marks it sent (emailed_at, resend_message_id) or
-- failed. The owner's late-notice dialog reads the latest row for a lease and
-- month to show when it was emailed. Owners write nothing: RLS is enabled with
-- one SELECT policy and no INSERT/UPDATE/DELETE policy (the lease_reminders
-- template). The default ACL still grants authenticated insert/update/delete,
-- so RLS is the barrier. The row holds ids, status and the Resend id only, no
-- names or addresses, so anonymize_deleted_user needs no change; like the other
-- ledger-derived tables it stays out of the owner data export. No updated_at
-- column, so no set_updated_at trigger. owner_user_id references public.users,
-- as rent_charges does (production baseline 2026-12-14).
--
-- gate_events_feature_check gains 'tenant_notice' (RESEARCH Pitfall 4):
-- checkTierEntitlement inserts its feature into gate_events on every 402, so
-- without the value each refusal from send-tenant-notice would raise into
-- Sentry instead of recording its analytics row.
--
-- get_gate_conversion_stats reports a fixed list of features, so it gains the
-- tenant_notice row (upgrade source tenant_notice_gate, the source
-- send-tenant-notice puts on its upgrade URL); without it the admin table never
-- shows these hits. The body is otherwise production's pg_get_functiondef
-- (md5(prosrc) 48f70a19f8b24113556e59def2b7a971), kept verbatim in the
-- rollback. create or replace keeps its grants and comment.

create table public.tenant_notices (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.users(id) on delete cascade,
  lease_id uuid not null references public.leases(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  -- documents are hard-deleted; the send record stays
  document_id uuid references public.documents(id) on delete set null,
  kind text not null check (kind in ('late_rent')),
  period_month date not null check (period_month = date_trunc('month', period_month)::date),
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed')),
  resend_message_id text,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);

create index tenant_notices_lease_period_idx
  on public.tenant_notices (lease_id, kind, period_month, created_at desc);
create index tenant_notices_owner_user_id_idx on public.tenant_notices (owner_user_id);
create index tenant_notices_tenant_id_idx on public.tenant_notices (tenant_id);
create index tenant_notices_document_id_idx on public.tenant_notices (document_id);

alter table public.tenant_notices enable row level security;

create policy tenant_notices_select_own
  on public.tenant_notices
  for select
  to authenticated
  using (owner_user_id = (select auth.uid()));

comment on table public.tenant_notices is
  'One row per late-rent notice email attempt. Written only by the send-tenant-notice Edge Function with the service role (pending, then sent or failed) and read by the owner''s late-notice dialog. Owners have SELECT only.';

alter table public.gate_events drop constraint if exists gate_events_feature_check;
alter table public.gate_events add constraint gate_events_feature_check
  check (feature = any (array['esign'::text, 'premium_reports'::text, 'tenant_notice'::text]));

CREATE OR REPLACE FUNCTION public.get_gate_conversion_stats(p_days integer DEFAULT 30)
 RETURNS TABLE(feature text, gate_hits bigint, distinct_users_hit bigint, upgrades_from_gate bigint, conversion_rate numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'p_days must be between 1 and 365';
  end if;
  if not public.is_admin() then
    raise exception 'Unauthorized';
  end if;

  return query
  with hit_counts as (
    select ge.feature, count(*)::bigint as gate_hits, count(distinct ge.user_id)::bigint as distinct_users_hit
    from public.gate_events ge
    where ge.hit_at >= now() - make_interval(days => p_days)
    group by ge.feature
  ),
  source_from_feature as (
    select 'esign'::text as feature, 'esign_gate'::text as source
    union all
    select 'premium_reports'::text as feature, 'reports_gate'::text as source
    union all
    select 'tenant_notice'::text as feature, 'tenant_notice_gate'::text as source
  ),
  upgrade_counts as (
    select sff.feature, count(distinct u.id)::bigint as upgrades_from_gate
    from source_from_feature sff
    left join public.users u
      on u.subscription_source = sff.source
      and u.subscription_status in ('active', 'trialing')
      and coalesce(u.subscription_updated_at, u.created_at) >= now() - make_interval(days => p_days)
    group by sff.feature
  )
  select
    sff.feature,
    coalesce(hc.gate_hits, 0) as gate_hits,
    coalesce(hc.distinct_users_hit, 0) as distinct_users_hit,
    coalesce(uc.upgrades_from_gate, 0) as upgrades_from_gate,
    case when coalesce(hc.distinct_users_hit, 0) = 0 then null
         else round(coalesce(uc.upgrades_from_gate, 0)::numeric / hc.distinct_users_hit, 4)
    end as conversion_rate
  from source_from_feature sff
  left join hit_counts hc on hc.feature = sff.feature
  left join upgrade_counts uc on uc.feature = sff.feature
  order by sff.feature;
end;
$function$;
