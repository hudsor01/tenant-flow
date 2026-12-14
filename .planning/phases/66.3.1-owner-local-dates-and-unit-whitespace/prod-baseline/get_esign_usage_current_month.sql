CREATE OR REPLACE FUNCTION public.get_esign_usage_current_month()
 RETURNS TABLE(used integer, cap integer, unlimited boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner    uuid := (select auth.uid());
  v_plan     text;
  v_status   text;
  v_used     integer;
  v_cap      constant integer := 25;
  v_paid     boolean;
  v_growth   boolean;
  v_max      boolean;
begin
  if v_owner is null then
    raise exception 'not authenticated'
      using errcode = '42501';
  end if;

  select lower(coalesce(subscription_plan, '')), subscription_status
    into v_plan, v_status
  from public.users
  where id = v_owner;

  -- The paid-feature statuses (GROWTH_AND_MAX_PLANS in _shared/tier-gate.ts).
  v_paid   := coalesce(v_status in ('active', 'trialing'), false);
  v_growth := v_paid and v_plan in ('growth',
                'price_1tvtaip3wcr53sdoqnue1inv', 'price_1tvtamp3wcr53sdon4kufrvn');
  v_max    := v_paid and v_plan in ('max', 'tenantflow_max',
                'price_1tvtaqp3wcr53sdo22vayfhp', 'price_1tvtaup3wcr53sdo5mnmsamf');

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = v_owner
    and event_type = 'send'
    and created_at >= date_trunc('month', now());

  return query select
    v_used,
    case when v_growth or v_max then v_cap else 0 end,
    v_max;
end;
$function$
