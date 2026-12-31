-- =============================================================================
-- A bank import that remembers who pays (phase 76, REMEMBER-01 to 03)
-- =============================================================================
-- Once a deposit is matched to a lease, the same payer's next deposit is
-- suggested for that lease. What is remembered is not stored: get_bank_deposits
-- returns the matched deposits as 'remembered', and the browser reads the payer
-- from what the bank wrote (src/lib/bank-import/remembered-payers.ts). Undoing a
-- match or reversing its payment therefore takes back what it taught.
--
-- - bank_transactions.forgotten: the owner removed what this deposit taught. It
--   stays matched. Matching another of their deposits teaches the payer again.
-- - forget_bank_payer runs as the caller, so row level security keeps it to the
--   caller's own rows. It takes the deposits' ids, too many for a web address.
-- - Only the newest 1,000 matched deposits are read.
-- - get_bank_deposits is the live function (md5 of its body
--   5c4d7c88291f98ec14bed87605410309) with that one list added.
--
-- ROLLBACK: rollbacks/<version>_bank_remembered_payers.rollback.sql.
-- =============================================================================

alter table public.bank_transactions add column forgotten boolean not null default false;
comment on column public.bank_transactions.forgotten is
	'The owner removed the payer this deposit taught. The deposit stays matched.';
comment on column public.bank_transactions.ignored is
	'The owner said this row is not one to record. With forgotten, the only columns they may change.';
grant update (forgotten) on table public.bank_transactions to authenticated;

create function public.forget_bank_payer(p_transaction_ids uuid[])
returns void
language sql
set search_path = ''
as $function$
	update public.bank_transactions set forgotten = true
	where id = any (p_transaction_ids) and owner_user_id = (select auth.uid());
$function$;
comment on function public.forget_bank_payer(uuid[]) is
	'Stops the caller''s matched deposits from suggesting their payer''s lease. Runs as the caller.';
revoke all on function public.forget_bank_payer(uuid[]) from public, anon, authenticated;
grant execute on function public.forget_bank_payer(uuid[]) to authenticated;

create or replace function public.get_bank_deposits()
returns jsonb
language sql
stable
set search_path = ''
as $function$
	with deposits as (
		select
			t.id, t.posted_on, t.amount, t.description, t.line, t.ignored, a.name as account,
			public.bank_transaction_is_matched(t.id) as matched
		from public.bank_transactions as t
		join public.bank_accounts as a on a.id = t.account_id
		where t.amount > 0
	),
	review as (
		select * from deposits where not matched and not ignored
		order by posted_on desc, line, id limit 100
	),
	reviewed as (
		select * from deposits where matched or ignored
		order by posted_on desc, line, id limit 100
	),
	span as (
		select min(posted_on) - 30 as first_day, max(posted_on) + 31 as last_day from review
	),
	charges as (
		select c.id, c.lease_id, c.type, c.description,
			coalesce(c.due_date, c.period_start, c.created_at::date) as due_date,
			c.amount - coalesce((
				select sum(r.amount) from public.rent_receipts as r where r.charge_id = c.id
			), 0) as owed
		from public.rent_charges as c
		join public.leases as l on l.id = c.lease_id and l.lease_status <> 'inactive'
		where c.reverses_id is null
			and not exists (select 1 from public.rent_charges as v where v.reverses_id = c.id)
	),
	open_charges as (
		select c.* from charges as c, span as s where c.owed > 0 and c.due_date <= s.last_day
	),
	receipts as (
		select r.id, r.lease_id, r.amount, r.received_date
		from public.rent_receipts as r
		join span as s on r.received_date between s.first_day and s.last_day
		where r.reverses_id is null
			and not exists (select 1 from public.rent_receipts as v where v.reverses_id = r.id)
			and not exists (select 1 from public.bank_matches as m where m.receipt_id = r.id)
			and not exists (select 1 from public.deposit_entries as d where d.rent_receipt_id = r.id)
	),
	payments as (
		select m.transaction_id, r.lease_id, r.amount, m.recorded
		from public.bank_matches as m
		join reviewed as w on w.id = m.transaction_id
		join public.rent_receipts as r on r.id = m.receipt_id
		where not exists (select 1 from public.rent_receipts as v where v.reverses_id = r.id)
	),
	remembered as (
		select distinct t.id, t.posted_on, t.description, r.lease_id
		from public.bank_transactions as t
		join public.bank_matches as m on m.transaction_id = t.id
		join public.rent_receipts as r on r.id = m.receipt_id
		join public.leases as l on l.id = r.lease_id and l.lease_status <> 'inactive'
		where t.amount > 0 and not t.forgotten
			and not exists (select 1 from public.rent_receipts as v where v.reverses_id = r.id)
		order by t.posted_on desc, t.id, r.lease_id limit 1000
	),
	named as (
		select l.id, p.name as property, u.unit_number as unit,
			(
				select coalesce(jsonb_agg(n.name order by n.name), '[]'::jsonb)
				from (
					select coalesce(
						nullif(btrim(concat_ws(' ', e.first_name, e.last_name)), ''), e.name
					) as name
					from public.lease_tenants as lt
					join public.tenants as e on e.id = lt.tenant_id
					where lt.lease_id = l.id
				) as n
				where n.name is not null
			) as tenants
		from public.leases as l
		join public.units as u on u.id = l.unit_id
		join public.properties as p on p.id = u.property_id
		where l.id in (
			select lease_id from open_charges
			union select lease_id from receipts
			union select lease_id from payments
			union select lease_id from remembered
		)
	)
	select jsonb_build_object(
		'review_total', (select count(*) from deposits where not matched and not ignored),
		'review', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'posted_on', posted_on, 'amount', amount,
				'description', description, 'account', account
			) order by posted_on desc, line, id), '[]'::jsonb) from review
		),
		'reviewed', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', w.id, 'posted_on', w.posted_on, 'amount', w.amount,
				'description', w.description, 'account', w.account,
				'payments', (
					select coalesce(jsonb_agg(jsonb_build_object(
						'lease_id', y.lease_id, 'amount', y.amount, 'recorded', y.recorded
					) order by y.lease_id, y.amount desc), '[]'::jsonb)
					from payments as y where y.transaction_id = w.id
				)
			) order by w.posted_on desc, w.line, w.id), '[]'::jsonb) from reviewed as w
		),
		'charges', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'lease_id', lease_id, 'type', type, 'description', description,
				'due_date', due_date, 'owed', owed
			) order by due_date, id), '[]'::jsonb) from open_charges
		),
		'receipts', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'lease_id', lease_id, 'amount', amount, 'received_date', received_date
			) order by received_date, id), '[]'::jsonb) from receipts
		),
		'remembered', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'lease_id', lease_id, 'description', description
			) order by posted_on desc, id, lease_id), '[]'::jsonb) from remembered
		),
		'leases', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'property', property, 'unit', unit, 'tenants', tenants
			) order by property, unit, id), '[]'::jsonb) from named
		)
	);
$function$;
