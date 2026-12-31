-- Rollback of *_bank_remembered_payers.sql. Which payers the owner removed is
-- lost; matches are untouched. get_bank_deposits goes back to its body before,
-- word for word, first, because the new one reads the dropped column.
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
		'leases', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'property', property, 'unit', unit, 'tenants', tenants
			) order by property, unit, id), '[]'::jsonb) from named
		)
	);
$function$;

drop function if exists public.forget_bank_payer(uuid[]);
alter table public.bank_transactions drop column if exists forgotten;
comment on column public.bank_transactions.ignored is
	'The owner said this row is not one to record. The only column they may change.';
