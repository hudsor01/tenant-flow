-- The monthly summary email to owners (Phase 71, DIGEST-01, DIGEST-02).
--
-- Over the first three days of a month, an hourly job calls the
-- send-owner-digest Edge Function, which emails each owner last month's rent
-- and where their rentals stand today.
--
--   * owner_digests: one row per owner per month. The unique key is the
--     exactly-once claim, the row id Resend's Idempotency-Key.
--   * claim_owner_digests: takes the next owners who are due one. A claim left
--     unfinished is taken again for 20 hours, inside the 24 hours Resend
--     remembers a key, so a repeat cannot send twice. After that it stays
--     'claimed' and is never sent.
--   * owner_digest: the figures. It asks get_rent_roll and get_dashboard_stats
--     as the owner, so the email and the app cannot disagree.
--   * notification_settings.monthly_summary: the owner's off switch.
--   * app_config owner_digest.enabled starts 'false': nothing is sent.
--
-- ROLLBACK: rollbacks/20261228172603_owner_digest.rollback.sql

alter table public.notification_settings
	add column monthly_summary boolean not null default true;

create table public.owner_digests (
	id uuid primary key default gen_random_uuid(),
	owner_user_id uuid not null references public.users (id) on delete cascade,
	month date not null check (month = date_trunc('month', month)::date),
	status text not null default 'claimed'
		check (status in ('claimed', 'sent', 'skipped', 'failed')),
	resend_message_id text,
	created_at timestamptz not null default now(),
	claimed_at timestamptz not null default now(),
	finished_at timestamptz,
	unique (owner_user_id, month)
);
comment on table public.owner_digests is
	'Monthly summary emails, one row per owner per month. Written only by claim_owner_digests and the send-owner-digest Edge Function.';

alter table public.owner_digests enable row level security;
revoke all on table public.owner_digests from public, anon, authenticated;
grant select, insert, update, delete on table public.owner_digests to service_role;
create policy service_role_only on public.owner_digests
	for all to service_role using (true) with check (true);

-- p_owner_id claims for that one owner: the single verified send.
create function public.claim_owner_digests(
	p_limit integer default 25,
	p_owner_id uuid default null
)
returns table (id uuid, owner_user_id uuid, email text, first_name text, month date)
language plpgsql
security definer
set search_path = ''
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
			and (u.is_admin or u.subscription_status in ('active', 'trialing', 'past_due'))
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
revoke all on function public.claim_owner_digests(integer, uuid)
	from public, anon, authenticated;
grant execute on function public.claim_owner_digests(integer, uuid) to service_role;

create function public.owner_digest(p_owner_id uuid, p_month date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_sub text := current_setting('request.jwt.claim.sub', true);
	v_claims text := current_setting('request.jwt.claims', true);
	v_rent jsonb;
	v_stats jsonb;
	v_result jsonb;
begin
	-- Both functions answer only the signed-in owner. Service role alone may
	-- call this one, and the caller's own claims are put back below.
	perform set_config('request.jwt.claim.sub', p_owner_id::text, true);
	perform set_config(
		'request.jwt.claims', jsonb_build_object('sub', p_owner_id)::text, true
	);
	v_rent := public.get_rent_roll(p_month, current_date) -> 'totals';
	v_stats := public.get_dashboard_stats(p_owner_id, current_date)::jsonb;
	perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
	perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);

	select jsonb_build_object(
		'today', current_date,
		'units', (v_stats #>> '{units,total}')::integer,
		'occupied', (v_stats #>> '{units,occupied}')::integer,
		'tracked_leases', (v_rent ->> 'tracked_leases')::integer,
		'untracked_leases', (v_rent ->> 'untracked_leases')::integer,
		'rent_due', coalesce((v_rent ->> 'charged')::numeric, 0),
		'rent_received', coalesce((v_rent ->> 'received')::numeric, 0),
		'still_owed', coalesce((v_rent ->> 'total_owed')::numeric, 0),
		'leases_ending', (v_stats #>> '{leases,expiringSoon}')::integer,
		'open_maintenance', (v_stats #>> '{maintenance,open}')::integer,
		'urgent_maintenance', (
			select count(*)
			from public.maintenance_requests as m
			where m.owner_user_id = p_owner_id
				and m.status not in ('completed', 'cancelled')
				and m.priority = 'urgent'
		),
		-- The first five of the leases get_dashboard_stats counts.
		'next_leases', coalesce((
			select jsonb_agg(jsonb_build_object(
				'property', e.name, 'unit', e.unit_number, 'end_date', e.end_date
			) order by e.end_date, e.name, e.unit_number)
			from (
				select p.name, n.unit_number, l.end_date
				from public.leases as l
				join public.units as n on n.id = l.unit_id
				join public.properties as p on p.id = n.property_id
				where l.owner_user_id = p_owner_id
					and p.owner_user_id = p_owner_id
					and l.lease_status = 'active'
					and n.status <> 'inactive'
					and p.status <> 'inactive'
					and l.end_date between current_date and current_date + 60
				order by l.end_date, p.name, n.unit_number
				limit 5
			) as e
		), '[]'::jsonb)
	) into v_result;
	return v_result;
end;
$function$;
revoke all on function public.owner_digest(uuid, date)
	from public, anon, authenticated;
grant execute on function public.owner_digest(uuid, date) to service_role;

insert into public.app_config (key, value)
values
	('owner_digest.url', 'https://bshjmbshupiibfiewpxb.supabase.co/functions/v1/send-owner-digest'),
	('owner_digest.secret', encode(extensions.gen_random_bytes(32), 'hex')),
	('owner_digest.enabled', 'false')
on conflict (key) do nothing;

create function public.invoke_send_owner_digest()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_url text;
	v_secret text;
begin
	if (select value from public.app_config where key = 'owner_digest.enabled') is distinct from 'true' then
		return;
	end if;
	select value into v_url from public.app_config where key = 'owner_digest.url';
	select value into v_secret from public.app_config where key = 'owner_digest.secret';
	if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
		return;
	end if;
	perform net.http_post(
		url := v_url,
		headers := jsonb_build_object(
			'Content-Type', 'application/json',
			'Authorization', 'Bearer ' || v_secret
		)
	);
end;
$function$;
revoke all on function public.invoke_send_owner_digest()
	from public, anon, authenticated;

-- 14:00 to 19:00 UTC is 8 AM to 1 PM Central in winter, on days 1 to 3.
select cron.schedule(
	'send-owner-digest', '12 14-19 1-3 * *',
	'select public.invoke_send_owner_digest()'
);
