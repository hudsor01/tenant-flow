-- The Free plan: up to 3 properties and 3 units, at no cost, once a trial or a
-- paid plan has ended. An owner who fits keeps the app open instead of being
-- locked out of it; one with more is asked to choose a plan, as before.
--
-- subscription_status 'free' is its own value, not 'active': the paid features
-- (e-sign, email reminders, premium reports) admit only 'active' and 'trialing',
-- so they stay closed whatever plan slug an ended subscription left behind.
--
-- One rule decides it, whoever ends the plan: expire_trials() writing 'expired',
-- or stripe-webhooks writing 'canceled' or 'incomplete_expired'. The trigger
-- changes that one value to 'free' when the owner fits. It leaves
-- subscription_updated_at as the writer set it, so the order of Stripe's events
-- (BILL-14) still holds. Limits are checked on INSERT and a deleted property or
-- unit cannot be restored, so an owner on Free never holds more than it covers.
--
-- Storage needs no change: get_owner_storage_limit_gb gives 1 GB to a status it
-- does not list. The four functions are production's with 'free' added (md5 of
-- each body before: get_user_plan_limits 1e0bef3c4d5b47dfafcfa601ffff2473,
-- owner_plan_admits 0463693b7800d8a00ca791115ae9ea3d, claim_owner_digests
-- 23e22b982c174df898551310ad2c5afe, anonymize_deleted_user
-- 3c7480d9a3bc3e71a2c969c30ef5ba64). CREATE OR REPLACE keeps their grants.
--
-- ROLLBACK: rollbacks/<version>_free_plan.rollback.sql.

create function public.owner_fits_free_plan(p_owner_id uuid)
 returns boolean
 language sql
 stable
 set search_path to ''
as $function$
  select (
    select count(*) from public.properties p
    where p.owner_user_id = p_owner_id and p.status <> 'inactive'
  ) <= 3
  and (
    select count(*) from public.units n
    join public.properties p on p.id = n.property_id
    where n.owner_user_id = p_owner_id
      and n.status <> 'inactive'
      and p.status <> 'inactive'
  ) <= 3;
$function$;

revoke all on function public.owner_fits_free_plan(uuid) from public, anon, authenticated, service_role;

create function public.move_ended_plan_to_free()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if public.owner_fits_free_plan(new.id) then
    new.subscription_status := 'free';
  end if;
  return new;
end;
$function$;

revoke all on function public.move_ended_plan_to_free() from public, anon, authenticated, service_role;

-- An admin is left as written: the plan gates do not apply to one.
create trigger move_ended_plan_to_free
  before update of subscription_status on public.users
  for each row
  when (
    new.subscription_status in ('expired', 'canceled', 'incomplete_expired')
    and new.is_admin is not true
  )
  execute function public.move_ended_plan_to_free();

create or replace function public.owner_plan_admits(p_user_id uuid)
 returns boolean
 language sql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
  -- Mirrors PROXY_ADMITTED_SUBSCRIPTION_STATUSES (src/lib/routes/private-routes.ts).
  select coalesce(
    (
      select u.is_admin
        or coalesce(u.subscription_status in ('active', 'trialing', 'past_due', 'free'), false)
      from public.users u
      where u.id = p_user_id
    ),
    false
  );
$function$;

create or replace function public.get_user_plan_limits(p_user_id uuid)
 returns table(properties_limit integer, units_limit integer, is_admin boolean)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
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
  -- while the status is a trial's or a paid plan's.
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
    -- The Free plan (PRICING_PLANS.FREE).
    when v_status = 'free' then
      v_props_limit := 3;
      v_units_limit := 3;
    else
      v_props_limit := 1;
      v_units_limit := 5;
  end case;

  return query select v_props_limit, v_units_limit, coalesce(v_admin, false);
end;
$function$;

create or replace function public.claim_owner_digests(p_limit integer default 25, p_owner_id uuid default null)
 returns table(id uuid, owner_user_id uuid, email text, first_name text, month date)
 language plpgsql
 security definer
 set search_path to ''
as $function$
#variable_conflict use_column
declare
	v_month date := (date_trunc('month', current_date) - interval '1 month')::date;
begin
	return query
	with again as (
		select d.id
		from public.owner_digests as d
		where d.month = v_month
			and d.status = 'claimed'
			and d.claimed_at < now() - interval '50 minutes'
			and d.created_at > now() - interval '20 hours'
			and (p_owner_id is null or d.owner_user_id = p_owner_id)
		order by d.created_at
		limit p_limit
		for update skip locked
	), reclaimed as (
		update public.owner_digests as d
		set claimed_at = now()
		from again
		where d.id = again.id
		returning d.id, d.owner_user_id
	), due as (
		select u.id
		from public.users as u
		where u.email is not null
			and u.status <> 'inactive'
			and u.deletion_requested_at is null
			and u.created_at < v_month + interval '1 month'
			and (u.is_admin or u.subscription_status in ('active', 'trialing', 'past_due', 'free'))
			and (p_owner_id is null or u.id = p_owner_id)
			and exists (
				select 1
				from public.units as n
				join public.properties as p on p.id = n.property_id
				where p.owner_user_id = u.id
					and p.status <> 'inactive'
					and n.status <> 'inactive'
			)
			and not exists (
				select 1 from public.owner_digests as d
				where d.owner_user_id = u.id and d.month = v_month
			)
		order by u.created_at, u.id
		limit greatest(p_limit - (select count(*) from again), 0)
	), added as (
		insert into public.owner_digests (owner_user_id, month)
		select due.id, v_month from due
		on conflict do nothing
		returning id, owner_user_id
	), taken as (
		select * from reclaimed union all select * from added
	)
	select t.id, t.owner_user_id, u.email, u.first_name, v_month
	from taken as t
	join public.users as u on u.id = t.owner_user_id;
end;
$function$;

create or replace function public.anonymize_deleted_user(p_user_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_has_active_leases boolean;
begin
  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception 'user % not found', p_user_id;
  end if;

  select exists(
    select 1 from public.leases
    where owner_user_id = p_user_id and lease_status = 'active'
  ) into v_has_active_leases;

  if v_has_active_leases then
    raise exception 'Cannot delete account with active leases. Please end all leases first.'
      using errcode = 'TF001';
  end if;

  -- 2026-12-29: a paid subscription must have ended or be set to end.
  if exists (
    select 1 from public.users
    where id = p_user_id
      and subscription_id is not null
      and not coalesce(subscription_cancel_at_period_end, false)
      and coalesce(subscription_status, '') not in ('', 'canceled', 'expired', 'incomplete_expired', 'free')
  ) then
    raise exception 'Cannot delete account with a subscription set to renew.'
      using errcode = 'TF002';
  end if;

  update public.properties set status = 'inactive' where owner_user_id = p_user_id;
  -- Phase 66.4 (C-2): the departing owner's recurring expenses stop.
  update public.expense_recurrences set active = false where owner_user_id = p_user_id;
  delete from public.activity where user_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;
  delete from public.notifications_archive where user_id = p_user_id;
  delete from public.user_preferences where user_id = p_user_id;
  delete from public.notification_settings where user_id = p_user_id;

  -- Phase 66 (D-12). Applications belong to a departing owner; see header (c).
  -- Applications first: link_id is ON DELETE SET NULL against
  -- rental_application_links, so the reverse order would set-null rows that are
  -- being deleted in the same statement block.
  delete from public.rental_applications where owner_user_id = p_user_id;
  delete from public.rental_application_links where owner_user_id = p_user_id;

  -- 2026-11-25: funnel events stay as anonymous counts, unlinked.
  update public.analytics_events set user_id = null where user_id = p_user_id;
  delete from public.signup_attribution where user_id = p_user_id;
  delete from public.owner_feedback where owner_user_id = p_user_id;
  -- 2026-12-26: imported bank files, their rows with them.
  delete from public.bank_accounts where owner_user_id = p_user_id;
  -- 2026-12-26: private notes about tenants, and the emails sent to them.
  delete from public.tenant_communications where owner_user_id = p_user_id;
  -- 2026-12-27: property key dates, with the owner's notes on them.
  delete from public.property_key_dates where owner_user_id = p_user_id;

  -- 2026-12-29: the profile photo files, removed by storage-cleanup.
  insert into public.storage_object_deletions (bucket_id, object_path, object_owner)
  select 'avatars', o.name, p_user_id::text
  from storage.objects as o
  where o.bucket_id = 'avatars'
    and o.name like p_user_id::text || '/%'
  on conflict (bucket_id, object_path) do nothing;

  update public.users
  set full_name = '[deleted user]',
      email = '[deleted-' || p_user_id::text || ']',
      first_name = null,
      last_name = null,
      phone = null,
      avatar_url = null,
      emergency_contact_name = null,
      emergency_contact_phone = null,
      emergency_contact_relationship = null,
      identity_verification_session_id = null,
      identity_verification_data = null,
      identity_verification_error = null,
      status = 'inactive',
      anonymized_at = now()
  where id = p_user_id;

  -- 2026-12-29: the sign-in itself, last. Its sessions, identities and
  -- factors cascade; the sign-in log names the email and has no foreign key.
  delete from auth.audit_log_entries where payload ->> 'actor_id' = p_user_id::text;
  delete from auth.users where id = p_user_id;
end;
$function$;

-- Accounts whose trial or plan has already ended and who fit get Free now.
update public.users u
set subscription_status = 'free'
where u.subscription_status in ('expired', 'canceled', 'incomplete_expired')
  and u.is_admin is not true
  and public.owner_fits_free_plan(u.id);
