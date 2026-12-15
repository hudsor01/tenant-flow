-- Rollback of 20261215015340_tenant_notices.sql: the production state captured
-- 2026-12-14 (.planning/phases/66.5-rent-roll-and-late-rent-alerts/
-- prod-baseline/). get_gate_conversion_stats is pg_get_functiondef verbatim
-- (md5(prosrc) 48f70a19f8b24113556e59def2b7a971); the CHECK is the two live
-- values. Re-adding the CHECK fails while any gate_events row has feature
-- 'tenant_notice'; delete those rows first. Dropping tenant_notices deletes
-- every notice send record.

drop table if exists public.tenant_notices;

alter table public.gate_events drop constraint if exists gate_events_feature_check;
alter table public.gate_events add constraint gate_events_feature_check
  check (feature = any (array['esign'::text, 'premium_reports'::text]));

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
