-- The free trial covers 5 properties and 25 units, Starter's limits, in place of
-- 1 and 5: an owner can load every rental before choosing a plan. Storage stays
-- at 1GB (get_owner_storage_limit_gb). An account with no plan that is not on a
-- trial keeps the 1 and 5 it had.
--
-- The body is production's (md5 5540fe81605b7f4204a004a1dbabbc91) with one
-- branch added. CREATE OR REPLACE keeps its grants: service_role only.
--
-- ROLLBACK: rollbacks/<version>_trial_plan_limits.rollback.sql.

create or replace function public.get_user_plan_limits(p_user_id uuid)
 returns table(properties_limit integer, units_limit integer, is_admin boolean)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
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
      or v_plan = 'price_1tvtaep3wcr53sdo7pbg6bcw' then
      v_props_limit := 5;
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
      v_props_limit := 5;
      v_units_limit := 25;
    else
      v_props_limit := 1;
      v_units_limit := 5;
  end case;

  return query select v_props_limit, v_units_limit, coalesce(v_admin, false);
end;
$function$;
