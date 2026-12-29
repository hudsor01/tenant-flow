-- Starter covers 10 properties (was 5) and sends 5 leases a month for
-- e-signature (was none); the free trial covers 10 properties too, so an owner
-- can try the plan they would buy. Growth and Max are unchanged. Every change
-- raises a limit, so no account loses anything. `create or replace` keeps each
-- function's grants. The two new Starter prices ($15 a month, $144 a year) are
-- read as Starter beside the two they replace. Mirrors src/config/pricing.ts.

CREATE OR REPLACE FUNCTION public.get_esign_usage_current_month()
 RETURNS TABLE(used integer, cap integer, unlimited boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_owner    uuid := (select auth.uid());
  v_plan     text;
  v_status   text;
  v_used     integer;
  v_paid     boolean;
  v_starter  boolean;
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

  -- The paid-feature statuses (ESIGN_PLANS in _shared/tier-gate.ts).
  v_paid   := coalesce(v_status in ('active', 'trialing'), false);
  v_starter := v_paid and v_plan in ('starter',
                'price_1urpahp3wcr53sdolf4kezf2', 'price_1urpaip3wcr53sdohn8pf03o',
                'price_1tvtaap3wcr53sdoymuzn7vf', 'price_1tvtaep3wcr53sdo7pbg6bcw');
  v_growth := v_paid and v_plan in ('growth',
                'price_1tvtaip3wcr53sdoqnue1inv', 'price_1tvtamp3wcr53sdon4kufrvn');
  v_max    := v_paid and v_plan in ('max', 'tenantflow_max',
                'price_1tvtaqp3wcr53sdo22vayfhp', 'price_1tvtaup3wcr53sdo5mnmsamf');

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = v_owner
    and event_type = 'send'
    -- UTC month on purpose (66.3.1 DATE-03, exempt): shows the quota window
    -- meter_esign_send enforces; a local month would disagree with the meter.
    and created_at >= date_trunc('month', now());

  return query select
    v_used,
    case when v_growth or v_max then 25 when v_starter then 5 else 0 end,
    v_max;
end;
$function$;

CREATE OR REPLACE FUNCTION public.meter_esign_send(p_owner uuid, p_lease uuid)
 RETURNS TABLE(allowed boolean, used integer, cap integer, unlimited boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_plan  text;
  v_used  integer;
  v_cap   integer := 25;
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

  if v_plan in ('starter',
                'price_1urpahp3wcr53sdolf4kezf2', 'price_1urpaip3wcr53sdohn8pf03o',
                'price_1tvtaap3wcr53sdoymuzn7vf', 'price_1tvtaep3wcr53sdo7pbg6bcw') then
    v_cap := 5;
  end if;

  select count(*) into v_used
  from public.esign_events
  where owner_user_id = p_owner
    and event_type = 'send'
    -- UTC month on purpose (66.3.1 DATE-03): the monthly e-sign quota is
    -- counted on the UTC month. The caller is the lease-signature Edge
    -- Function (service_role), with no owner browser.
    and created_at >= date_trunc('month', now());

  if v_used >= v_cap then
    return query select false, v_used, v_cap, false;
    return;
  end if;

  insert into public.esign_events (owner_user_id, lease_id)
  values (p_owner, p_lease);
  return query select true, v_used + 1, v_cap, false;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_plan_limits(p_user_id uuid)
 RETURNS TABLE(properties_limit integer, units_limit integer, is_admin boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_plan         text;
  v_status       text;
  v_admin        boolean;
  v_props_limit  integer;
  v_units_limit  integer;
begin
  select u.subscription_plan, u.subscription_status, u.is_admin
    into v_plan, v_status, v_admin
  from public.users u
  where u.id = p_user_id;

  -- An ended subscription keeps its plan slug, so the slug is the plan only
  -- while the status is one the proxy admits (PROXY_ADMITTED_SUBSCRIPTION_STATUSES).
  if v_status is null or v_status not in ('active', 'trialing', 'past_due') then
    v_plan := null;
  end if;

  v_plan := lower(coalesce(v_plan, ''));

  case
    when v_plan = 'starter'
      or v_plan = 'price_1tvtaap3wcr53sdoymuzn7vf'
      or v_plan = 'price_1tvtaep3wcr53sdo7pbg6bcw'
      or v_plan = 'price_1urpahp3wcr53sdolf4kezf2'
      or v_plan = 'price_1urpaip3wcr53sdohn8pf03o' then
      v_props_limit := 10;
      v_units_limit := 25;
    when v_plan = 'growth'
      or v_plan = 'price_1tvtaip3wcr53sdoqnue1inv'
      or v_plan = 'price_1tvtamp3wcr53sdon4kufrvn' then
      v_props_limit := 20;
      v_units_limit := 100;
    when v_plan = 'max'
      or v_plan = 'tenantflow_max'
      or v_plan = 'price_1tvtaqp3wcr53sdo22vayfhp'
      or v_plan = 'price_1tvtaup3wcr53sdo5mnmsamf' then
      v_props_limit := -1;
      v_units_limit := -1;
    -- The free trial, before a plan is chosen (PRICING_PLANS.FREETRIAL).
    when v_plan = '' and v_status = 'trialing' then
      v_props_limit := 10;
      v_units_limit := 25;
    else
      v_props_limit := 1;
      v_units_limit := 5;
  end case;

  return query select v_props_limit, v_units_limit, coalesce(v_admin, false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_owner_storage_limit_gb(p_owner uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_plan   text;
  v_status text;
  v_admin  boolean;
begin
  select lower(coalesce(subscription_plan, '')), subscription_status, is_admin
    into v_plan, v_status, v_admin
  from public.users
  where id = p_owner;

  -- Admins are exempt, as from the property and unit limits.
  if coalesce(v_admin, false) then
    return -1;
  end if;

  -- An ended subscription keeps its plan slug: the no-plan tier applies.
  if v_status is null or v_status not in ('active', 'trialing', 'past_due') then
    return 1;
  end if;

  return case v_plan
    when 'starter'                        then 10
    when 'price_1tvtaap3wcr53sdoymuzn7vf' then 10
    when 'price_1tvtaep3wcr53sdo7pbg6bcw' then 10
    when 'price_1urpahp3wcr53sdolf4kezf2' then 10
    when 'price_1urpaip3wcr53sdohn8pf03o' then 10
    when 'growth'                         then 50
    when 'price_1tvtaip3wcr53sdoqnue1inv' then 50
    when 'price_1tvtamp3wcr53sdon4kufrvn' then 50
    when 'max'                            then -1
    when 'tenantflow_max'                 then -1
    when 'price_1tvtaqp3wcr53sdo22vayfhp' then -1
    when 'price_1tvtaup3wcr53sdo5mnmsamf' then -1
    else 1
  end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_user_feature_access(p_user_id text, p_feature text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_stripe_customer_id text;
  v_price_id           text;
  v_plan_tier          text;
BEGIN
  IF p_user_id is distinct from (SELECT auth.uid())::text then
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'stripe')
     AND to_regclass('stripe.customers') IS NOT NULL
     AND to_regclass('stripe.subscriptions') IS NOT NULL
  THEN
    SELECT id INTO v_stripe_customer_id
    FROM stripe.customers
    WHERE (metadata->>'user_id')::uuid = p_user_id::uuid
    LIMIT 1;

    IF v_stripe_customer_id IS NOT NULL THEN
      SELECT si.price INTO v_price_id
      FROM stripe.subscriptions s
      JOIN stripe.subscription_items si ON si.subscription = s.id
      WHERE s.customer = v_stripe_customer_id
        AND s.status IN ('active', 'trialing')
      ORDER BY s.created DESC
      LIMIT 1;
    END IF;
  END IF;

  v_plan_tier := CASE v_price_id
    WHEN 'price_1RgguDP3WCR53Sdo1lJmjlD5' THEN 'FREETRIAL'
    WHEN 'price_1TVTaAP3WCR53SdoYMUZN7Vf' THEN 'STARTER'
    WHEN 'price_1TVTaEP3WCR53Sdo7pbg6BCW' THEN 'STARTER'
    WHEN 'price_1UrpahP3WCR53SdoLF4KEzF2' THEN 'STARTER'
    WHEN 'price_1UrpaiP3WCR53SdoHN8pF03O' THEN 'STARTER'
    WHEN 'price_1TVTaIP3WCR53SdoqnUe1Inv' THEN 'GROWTH'
    WHEN 'price_1TVTaMP3WCR53SdoN4kufrVn' THEN 'GROWTH'
    WHEN 'price_1TVTaQP3WCR53Sdo22VAYfhp' THEN 'TENANTFLOW_MAX'
    WHEN 'price_1TVTaUP3WCR53Sdo5mnmSAmF' THEN 'TENANTFLOW_MAX'
    ELSE 'FREETRIAL'
  END;

  RETURN CASE p_feature
    WHEN 'basic_properties'  THEN true
    WHEN 'maintenance'       THEN true
    WHEN 'financial_reports' THEN true
    WHEN 'api_access'        THEN v_plan_tier IN ('GROWTH', 'TENANTFLOW_MAX')
    WHEN 'white_label'       THEN v_plan_tier = 'TENANTFLOW_MAX'
    ELSE true
  END;
END;
$function$;
