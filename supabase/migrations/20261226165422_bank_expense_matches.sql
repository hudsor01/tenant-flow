-- =============================================================================
-- Match bank withdrawals to expenses (phase 66.7 plan 04, BANK-02)
-- =============================================================================
-- The other half of bank_matches: what the owner confirmed about each
-- withdrawal they imported. Nothing is recorded without a confirmation.
--
-- - bank_expense_matches: one expense per withdrawal, and one withdrawal per
--   expense. recorded says the match added the expense; otherwise the owner
--   had, and the match only points at it.
-- - A MATCH COUNTS ONLY WHILE ITS EXPENSE DOES: deleting the expense, here or
--   on the Expenses page, sends the withdrawal back to review.
-- - match_bank_withdrawal saves the expense and its match together or not at
--   all, for the withdrawal's own amount and day.
-- - PRIVACY: the bank's description is not copied to the expense, which
--   outlives an erased account. The payee is the one the owner confirmed.
-- - bank_transaction_is_matched, undo_bank_match and bank_import_keep_matched
--   now cover both kinds of row.
-- - amounts are numeric(10,2) DOLLARS.
--
-- ROLLBACK: rollbacks/<version>_bank_expense_matches.rollback.sql.
-- =============================================================================

create table public.bank_expense_matches (
	transaction_id uuid primary key references public.bank_transactions(id) on delete cascade,
	expense_id     uuid not null unique references public.expenses(id) on delete cascade,
	owner_user_id  uuid not null references public.users(id) on delete cascade,
	recorded       boolean not null,
	created_at     timestamptz not null default now()
);
create index idx_bank_expense_matches_owner on public.bank_expense_matches (owner_user_id);
comment on table public.bank_expense_matches is
	'The expense a bank withdrawal was, as its owner confirmed. A match whose expense is deleted no longer counts. Written only by match_bank_withdrawal and undo_bank_match.';

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE.
alter table public.bank_expense_matches enable row level security;
revoke all on table public.bank_expense_matches from public, anon, authenticated;
grant select on table public.bank_expense_matches to authenticated;
create policy bank_expense_matches_select_owner on public.bank_expense_matches
	for select to authenticated using (owner_user_id = (select auth.uid()));

create or replace function public.bank_transaction_is_matched(p_transaction_id uuid)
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
	) or exists (
		select 1 from public.bank_expense_matches as m
		join public.expenses as x on x.id = m.expense_id and x.status <> 'inactive'
		where m.transaction_id = p_transaction_id
	);
$function$;
comment on function public.bank_transaction_is_matched(uuid) is
	'True while a payment or expense matched to this bank row still stands. Runs as the caller.';

create function public.get_bank_withdrawals()
returns jsonb
language sql
stable
set search_path = ''
as $function$
	with withdrawals as (
		select
			t.id, t.posted_on, -t.amount as amount, t.description, t.line, t.ignored,
			a.name as account, public.bank_transaction_is_matched(t.id) as matched
		from public.bank_transactions as t
		join public.bank_accounts as a on a.id = t.account_id
		where t.amount < 0
	),
	review as (
		select * from withdrawals where not matched and not ignored
		order by posted_on desc, line, id limit 100
	),
	reviewed as (
		select * from withdrawals where matched or ignored
		order by posted_on desc, line, id limit 100
	),
	span as (
		select min(posted_on) - 30 as first_day, max(posted_on) + 30 as last_day from review
	),
	costs as (
		select x.id, x.amount, x.expense_date, x.category, x.vendor_name,
			x.property_id, p.name as property, p.status as property_status,
			u.id as unit_id, u.unit_number as unit, u.status as unit_status
		from public.expenses as x
		join public.properties as p on p.id = x.property_id
		left join public.units as u on u.id = x.unit_id
		where x.status <> 'inactive'
	),
	unmatched as (
		select c.* from costs as c
		join span as s on c.expense_date between s.first_day and s.last_day
		where not exists (
			select 1 from public.bank_expense_matches as m where m.expense_id = c.id
		)
	),
	-- The last expense of each payee, and of each description matched before.
	latest as (
		select distinct on (coalesce(t.description, ''), lower(coalesce(c.vendor_name, '')))
			t.description as said, c.*
		from costs as c
		left join public.bank_expense_matches as m on m.expense_id = c.id
		left join public.bank_transactions as t on t.id = m.transaction_id
		where c.property_status <> 'inactive'
			and (c.vendor_name is not null or t.description is not null)
		order by coalesce(t.description, ''), lower(coalesce(c.vendor_name, '')),
			c.expense_date desc, c.id
	),
	history as (
		select * from latest order by expense_date desc, id limit 1000
	)
	select jsonb_build_object(
		'review_total', (select count(*) from withdrawals where not matched and not ignored),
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
				'expense', (
					select jsonb_build_object(
						'amount', c.amount, 'category', c.category, 'vendor_name', c.vendor_name,
						'property', c.property, 'unit', c.unit, 'recorded', m.recorded
					)
					from public.bank_expense_matches as m
					join costs as c on c.id = m.expense_id
					where m.transaction_id = w.id
				)
			) order by w.posted_on desc, w.line, w.id), '[]'::jsonb) from reviewed as w
		),
		'expenses', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'id', id, 'amount', amount, 'expense_date', expense_date, 'category', category,
				'vendor_name', vendor_name, 'property', property, 'unit', unit
			) order by expense_date desc, id), '[]'::jsonb) from unmatched
		),
		'history', (
			select coalesce(jsonb_agg(jsonb_build_object(
				'said', said, 'vendor_name', vendor_name, 'category', category,
				'property_id', property_id, 'property', property,
				'unit_id', case when unit_status <> 'inactive' then unit_id end,
				'unit', case when unit_status <> 'inactive' then unit end
			) order by expense_date desc, id), '[]'::jsonb) from history
		)
	);
$function$;
comment on function public.get_bank_withdrawals() is
	'The caller''s bank withdrawals, as positive amounts: the newest 100 to review and the newest 100 reviewed, with the unmatched expenses they could be and the last expense of each payee. Runs as the caller, so RLS keeps it to their own rows.';

create function public.match_bank_withdrawal(
	p_transaction_id uuid,
	p_expense_id uuid default null,
	p_property_id uuid default null,
	p_unit_id uuid default null,
	p_category text default null,
	p_vendor_name text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_owner uuid := (select auth.uid());
	v_withdrawal public.bank_transactions;
	v_expense uuid := p_expense_id;
begin
	perform public.assert_owner_can_write();

	-- Held to the end, so one withdrawal is matched once.
	select * into v_withdrawal from public.bank_transactions
	where id = p_transaction_id and owner_user_id = v_owner and amount < 0
	for update;
	if not found then
		raise exception 'Access denied' using errcode = '42501';
	end if;
	if v_withdrawal.ignored or public.bank_transaction_is_matched(p_transaction_id) then
		raise exception 'This withdrawal was already reviewed.' using errcode = '22023';
	end if;
	if v_withdrawal.posted_on > current_date + 1 then
		raise exception 'This withdrawal has a date in the future.' using errcode = '22023';
	end if;
	-- What is left is a match whose expense was deleted.
	delete from public.bank_expense_matches where transaction_id = p_transaction_id;

	if v_expense is not null then
		perform 1 from public.expenses
		where id = v_expense and owner_user_id = v_owner and status <> 'inactive'
		for update;
		if not found
			or exists (select 1 from public.bank_expense_matches where expense_id = v_expense) then
			raise exception 'That expense can no longer be matched.' using errcode = '22023';
		end if;
	else
		perform 1 from public.properties
		where id = p_property_id and owner_user_id = v_owner and status <> 'inactive';
		if not found then
			raise exception 'Choose one of your properties.' using errcode = '22023';
		end if;
		-- expenses_derive_and_check holds the unit to the property.
		insert into public.expenses
			(owner_user_id, property_id, unit_id, category, vendor_name, amount, expense_date, status)
		values (
			v_owner, p_property_id, p_unit_id, p_category,
			nullif(left(btrim(p_vendor_name), 100), ''),
			-v_withdrawal.amount, v_withdrawal.posted_on, 'active'
		)
		returning id into v_expense;
	end if;

	insert into public.bank_expense_matches (transaction_id, expense_id, owner_user_id, recorded)
	values (p_transaction_id, v_expense, v_owner, p_expense_id is null);
end;
$function$;
comment on function public.match_bank_withdrawal(uuid, uuid, uuid, uuid, text, text) is
	'Confirms what one of the caller''s bank withdrawals was: an expense already recorded, by id, or a new one for its amount and day. All or nothing. Refused on a lapsed plan.';

create or replace function public.undo_bank_match(p_transaction_id uuid, p_today date)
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
	update public.expenses as x set status = 'inactive'
	from public.bank_expense_matches as m
	where m.transaction_id = p_transaction_id and m.recorded
		and x.id = m.expense_id and x.status <> 'inactive';
	delete from public.bank_expense_matches where transaction_id = p_transaction_id;
	update public.bank_transactions set ignored = false where id = p_transaction_id;
end;
$function$;
comment on function public.undo_bank_match(uuid, date) is
	'Sends one of the caller''s bank rows back to review: reverses the payments and deletes the expense its match recorded, and leaves alone those the owner had recorded.';

create or replace function public.bank_import_keep_matched()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
	if pg_trigger_depth() = 1 and exists (
		select 1 from public.bank_transactions as t
		where t.import_id = old.id and public.bank_transaction_is_matched(t.id)
	) then
		raise exception 'Undo what you matched from this file first.' using errcode = '22023';
	end if;
	return old;
end;
$function$;

revoke all on function public.get_bank_withdrawals() from public, anon, authenticated;
revoke all on function public.match_bank_withdrawal(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.get_bank_withdrawals() to authenticated;
grant execute on function public.match_bank_withdrawal(uuid, uuid, uuid, uuid, text, text) to authenticated;
