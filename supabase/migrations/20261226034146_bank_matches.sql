-- =============================================================================
-- Match bank deposits to rent (phase 66.7 plan 03, BANK-02)
-- =============================================================================
-- What the owner confirmed about each deposit they imported: the rent payments
-- it was, or that it isn't rent. Nothing is recorded without a confirmation.
--
-- - bank_matches: one row per rent payment. recorded says the match wrote the
--   payment; otherwise the owner had recorded it and the match only points at it.
-- - A MATCH COUNTS ONLY WHILE ITS PAYMENT DOES: reversing the payment, here or
--   on the lease, sends the deposit back to review. The ledger is append-only,
--   so this is read from the reversal and kept nowhere else.
-- - match_bank_deposit writes the payments and their matches together or not at
--   all, never more than a charge still owes nor more than the deposit. Less is
--   allowed: a first deposit often holds a security deposit too.
-- - bank_transactions.ignored: the owner said it isn't rent.
-- - An import with a matched deposit can't be removed until the match is undone.
-- - PRIVACY: the bank's description is not copied to the payment, which outlives
--   an erased account.
-- - amounts are numeric(10,2) DOLLARS.
--
-- ROLLBACK: rollbacks/<version>_bank_matches.rollback.sql.
-- =============================================================================

alter table public.bank_transactions add column ignored boolean not null default false;
comment on column public.bank_transactions.ignored is
	'The owner said this row is not one to record. The only column they may change.';
grant update (ignored) on table public.bank_transactions to authenticated;
create policy bank_transactions_update_owner on public.bank_transactions
	for update to authenticated
	using (owner_user_id = (select auth.uid()))
	with check (owner_user_id = (select auth.uid()));

create table public.bank_matches (
	receipt_id     uuid primary key references public.rent_receipts(id) on delete cascade,
	transaction_id uuid not null references public.bank_transactions(id) on delete cascade,
	owner_user_id  uuid not null references public.users(id) on delete cascade,
	recorded       boolean not null,
	created_at     timestamptz not null default now()
);
create index idx_bank_matches_transaction on public.bank_matches (transaction_id);
create index idx_bank_matches_owner on public.bank_matches (owner_user_id);
comment on table public.bank_matches is
	'The rent payments a bank deposit was, as its owner confirmed. A match whose payment is reversed no longer counts. Written only by match_bank_deposit and undo_bank_match.';

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE.
alter table public.bank_matches enable row level security;
revoke all on table public.bank_matches from public, anon, authenticated;
grant select on table public.bank_matches to authenticated;
create policy bank_matches_select_owner on public.bank_matches
	for select to authenticated using (owner_user_id = (select auth.uid()));

create function public.bank_transaction_is_matched(p_transaction_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $function$
	select exists (
		select 1 from public.bank_matches as m
		where m.transaction_id = p_transaction_id
			and not exists (
				select 1 from public.rent_receipts as v where v.reverses_id = m.receipt_id
			)
	);
$function$;
comment on function public.bank_transaction_is_matched(uuid) is
	'True while a payment matched to this bank row still stands. Runs as the caller.';

create function public.get_bank_deposits()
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
comment on function public.get_bank_deposits() is
	'The caller''s bank deposits: the newest 100 to review and the newest 100 reviewed, with the unpaid charges and unmatched payments they could be. Runs as the caller, so RLS keeps it to their own rows.';

create function public.match_bank_deposit(
	p_transaction_id uuid,
	p_receipt_ids uuid[],
	p_charges jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_owner uuid := (select auth.uid());
	v_deposit public.bank_transactions;
	v_left numeric;
	v_receipt uuid;
	v_amount numeric;
	v_owed numeric;
	v_line record;
begin
	perform public.assert_owner_can_write();

	-- Held to the end, so one deposit is matched once.
	select * into v_deposit from public.bank_transactions
	where id = p_transaction_id and owner_user_id = v_owner and amount > 0
	for update;
	if not found then
		raise exception 'Access denied' using errcode = '42501';
	end if;
	if v_deposit.ignored or public.bank_transaction_is_matched(p_transaction_id) then
		raise exception 'This deposit was already reviewed.' using errcode = '22023';
	end if;
	if v_deposit.posted_on > current_date + 1 then
		raise exception 'This deposit has a date in the future.' using errcode = '22023';
	end if;
	v_left := v_deposit.amount;

	for v_receipt in
		select distinct x from unnest(p_receipt_ids) as x order by x
	loop
		select r.amount into v_amount from public.rent_receipts as r
		where r.id = v_receipt and r.owner_user_id = v_owner and r.reverses_id is null
		for update;
		if not found
			or exists (select 1 from public.rent_receipts where reverses_id = v_receipt)
			or exists (select 1 from public.bank_matches where receipt_id = v_receipt) then
			raise exception 'That payment can no longer be matched.' using errcode = '22023';
		end if;
		v_left := v_left - v_amount;
		insert into public.bank_matches (receipt_id, transaction_id, owner_user_id, recorded)
		values (v_receipt, p_transaction_id, v_owner, false);
	end loop;

	for v_line in
		select x.charge_id, sum(x.amount) as amount
		from jsonb_to_recordset(p_charges) as x(charge_id uuid, amount numeric)
		group by x.charge_id order by x.charge_id
	loop
		select c.amount into v_owed from public.rent_charges as c
		where c.id = v_line.charge_id and c.owner_user_id = v_owner and c.reverses_id is null
		for update;
		if not found
			or exists (select 1 from public.rent_charges where reverses_id = v_line.charge_id) then
			raise exception 'That charge can no longer be paid.' using errcode = '22023';
		end if;
		-- A statement of its own: the row lock is what makes this sum current.
		v_owed := v_owed - coalesce((
			select sum(r.amount) from public.rent_receipts as r where r.charge_id = v_line.charge_id
		), 0);
		if (v_line.amount > 0 and v_line.amount = round(v_line.amount, 2)
			and v_line.amount <= v_owed) is not true then
			raise exception 'That is more than is still owed on a charge.' using errcode = '22023';
		end if;
		v_left := v_left - v_line.amount;
		insert into public.rent_receipts
			(charge_id, lease_id, owner_user_id, amount, method, received_date)
		select c.id, c.lease_id, v_owner, v_line.amount, 'Bank deposit', v_deposit.posted_on
		from public.rent_charges as c where c.id = v_line.charge_id
		returning id into v_receipt;
		insert into public.bank_matches (receipt_id, transaction_id, owner_user_id, recorded)
		values (v_receipt, p_transaction_id, v_owner, true);
	end loop;

	if v_left < 0 then
		raise exception 'That is more than the deposit.' using errcode = '22023';
	end if;
	if v_left = v_deposit.amount then
		raise exception 'Choose what this deposit paid.' using errcode = '22023';
	end if;
end;
$function$;
comment on function public.match_bank_deposit(uuid, uuid[], jsonb) is
	'Confirms what one of the caller''s bank deposits paid: payments already recorded, by id, and new ones from an array of {charge_id, amount} in dollars. All or nothing. Refused on a lapsed plan.';

create function public.undo_bank_match(p_transaction_id uuid, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_owner uuid := (select auth.uid());
	v_match record;
begin
	perform 1 from public.bank_transactions
	where id = p_transaction_id and owner_user_id = v_owner
	for update;
	if not found then
		raise exception 'Access denied' using errcode = '42501';
	end if;
	for v_match in
		select receipt_id from public.bank_matches
		where transaction_id = p_transaction_id and recorded order by receipt_id
	loop
		perform public.reverse_receipt(v_match.receipt_id, p_today);
	end loop;
	delete from public.bank_matches where transaction_id = p_transaction_id;
	update public.bank_transactions set ignored = false where id = p_transaction_id;
end;
$function$;
comment on function public.undo_bank_match(uuid, date) is
	'Sends one of the caller''s bank deposits back to review: reverses the payments its match recorded, and leaves alone those the owner had recorded.';

-- Removing a file would leave its payments with no trace of where they came
-- from. Deeper than one trigger is the account being erased.
create function public.bank_import_keep_matched()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
	if pg_trigger_depth() = 1 and exists (
		select 1 from public.bank_transactions as t
		where t.import_id = old.id and public.bank_transaction_is_matched(t.id)
	) then
		raise exception 'Undo the deposits you matched from this file first.' using errcode = '22023';
	end if;
	return old;
end;
$function$;
create trigger bank_imports_keep_matched
	before delete on public.bank_imports
	for each row execute function public.bank_import_keep_matched();

revoke all on function public.bank_transaction_is_matched(uuid) from public, anon, authenticated;
revoke all on function public.get_bank_deposits() from public, anon, authenticated;
revoke all on function public.match_bank_deposit(uuid, uuid[], jsonb) from public, anon, authenticated;
revoke all on function public.undo_bank_match(uuid, date) from public, anon, authenticated;
revoke all on function public.bank_import_keep_matched() from public, anon, authenticated;
grant execute on function public.bank_transaction_is_matched(uuid) to authenticated;
grant execute on function public.get_bank_deposits() to authenticated;
grant execute on function public.match_bank_deposit(uuid, uuid[], jsonb) to authenticated;
grant execute on function public.undo_bank_match(uuid, date) to authenticated;
