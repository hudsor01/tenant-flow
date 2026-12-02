CREATE OR REPLACE FUNCTION public.meter_esign_send(p_owner uuid, p_lease uuid)
 RETURNS TABLE(allowed boolean, used integer, cap integer, unlimited boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plan  text;
  v_used  integer;
  v_cap   constant integer := 25;
begin
  perform pg_advisory_xact_lock(hashtextextended('esign:' || p_owner::text, 0));

  select lower(coalesce(subscription_plan, '')) into v_plan
  from public.users
  where id = p_owner;

  if v_plan in ('max', 'tenantflow_max',
                'price_1tvtaqp3wcr53sdo22vayfhp', 'price_1tvtaup3wcr53sdo5mnmsamf') then
    insert into public.esign_events (owner_user_id, lease_id)
    values (p_owner, p_lease);
    return query select true, null::integer, v_cap, true;
    return;
  end if;

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = p_owner
    and event_type = 'send'
    and created_at >= date_trunc('month', now());

  if v_used >= v_cap then
    return query select false, v_used, v_cap, false;
    return;
  end if;

  insert into public.esign_events (owner_user_id, lease_id)
  values (p_owner, p_lease);
  return query select true, v_used + 1, v_cap, false;
end;
$function$
