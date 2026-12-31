-- Rollback of _v11_audit_fixes.sql: the four functions as they were, then the
-- columns and the key. A withdrawal matched to a split receipt keeps its first
-- part only, since the old key allows one expense each. Roll the app back first.
create or replace function public.start_lease_ledger(
  p_lease_id uuid,
  p_start_date date,
  p_opening_balance numeric,
  p_balance_includes_month_rent boolean default false,
  p_first_month_rent numeric default null
)
 returns void
 language plpgsql
 security definer
 set search_path to public, pg_temp
as $function$
declare
  v_owner uuid := (select auth.uid());
  v_lease record;
  v_opening numeric := p_opening_balance;
  v_month date;
  v_due date;
  v_first_month date;
  v_rows integer;
begin
  -- QA 2026-11-28 B-01: a lapsed owner adds no records.
  perform public.assert_owner_can_write();

  -- The lease row is locked, so two starts of one lease run one after the
  -- other and the second meets the first one's opening line.
  select l.start_date, l.end_date, l.rent_amount, l.payment_day, l.lease_status
    into v_lease
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner
     for update;

  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  -- One opening balance per ledger. A reversed opening line (and its
  -- reversal) does not count, so a start that was reversed can be redone.
  if exists (
    select 1 from public.rent_charges c
    where c.lease_id = p_lease_id
      and c.type = 'opening'
      and c.reverses_id is null
      and not exists (
        select 1 from public.rent_charges v where v.reverses_id = c.id
      )
  ) then
    raise exception 'Rent tracking has already started for this lease. Reverse its opening balance before starting again.'
      using errcode = '22023';
  end if;

  -- P1-10: the balance includes the tracking month's rent, which fell due
  -- before the tracking date, so generate_lease_rent_charges never charges
  -- it. It is recorded as that month's rent charge and taken out of the
  -- opening balance; the total owed is the balance the owner entered.
  if p_balance_includes_month_rent then
    v_month := date_trunc('month', p_start_date)::date;
    v_due := v_month + (
      least(
        v_lease.payment_day,
        extract(day from (v_month + interval '1 month' - interval '1 day'))::int
      ) - 1
    );

    if (v_due < p_start_date) is not true then
      raise exception 'This month''s rent is due on or after the tracking date, so it is added to the ledger automatically. Leave it out of the balance.'
        using errcode = '22023';
    end if;

    if (v_due >= v_lease.start_date
        and (v_lease.end_date is null or v_lease.end_date >= v_month)) is not true then
      raise exception 'This lease has no rent due in the month tracking starts, so the balance cannot include it.'
        using errcode = '22023';
    end if;

    if (v_lease.lease_status in ('active','ended','expired','terminated')) is not true then
      raise exception 'Rent is charged only on a lease that is active or has ended, so the balance cannot include this month''s rent.'
        using errcode = '22023';
    end if;

    if (p_opening_balance >= v_lease.rent_amount) is not true then
      raise exception 'The balance is less than the monthly rent. Answer No, and add the unpaid part of this month''s rent with Add line.'
        using errcode = '22023';
    end if;

    insert into public.rent_charges (
      lease_id, owner_user_id, type, amount, period_start, due_date, description
    )
    values (
      p_lease_id, v_owner, 'rent', v_lease.rent_amount::numeric(10,2), v_month, v_due,
      'Monthly rent'
    )
    on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'This month already has a rent charge on this lease''s ledger.'
        using errcode = '22023';
    end if;

    v_opening := p_opening_balance - v_lease.rent_amount;
  end if;

  -- P1-2: a prorated first month. The lease's start month fell due before
  -- the lease began, so generate_lease_rent_charges charges nothing for it;
  -- the owner's amount is that month's rent charge, due the day the lease
  -- starts. Only when tracking starts in that month, on or before the start
  -- date: rent due before the tracking date belongs in the opening balance.
  if p_first_month_rent is not null then
    v_first_month := date_trunc('month', v_lease.start_date)::date;

    if (round(p_first_month_rent, 2) > 0
        and round(p_first_month_rent, 2) <= v_lease.rent_amount) is not true then
      raise exception 'Enter a prorated rent above $0 and no more than the monthly rent.'
        using errcode = '22023';
    end if;

    if (v_first_month = date_trunc('month', p_start_date)::date
        and v_lease.start_date >= p_start_date
        and v_first_month + (
              least(
                v_lease.payment_day,
                extract(day from (v_first_month + interval '1 month' - interval '1 day'))::int
              ) - 1
            ) < v_lease.start_date
        and v_lease.lease_status in ('active','ended','expired','terminated')) is not true then
      raise exception 'Prorated first-month rent can be added only when tracking starts in the month the lease starts, on or before its start date, and that month''s rent fell due before the lease began.'
        using errcode = '22023';
    end if;

    insert into public.rent_charges (
      lease_id, owner_user_id, type, amount, period_start, due_date, description
    )
    values (
      p_lease_id, v_owner, 'rent', round(p_first_month_rent, 2), v_first_month,
      v_lease.start_date, 'Prorated rent'
    )
    on conflict (lease_id, period_start) where type = 'rent' and reverses_id is null do nothing;

    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'The lease''s first month already has a rent charge on this ledger.'
        using errcode = '22023';
    end if;
  end if;

  update public.leases
  set ledger_start_date = p_start_date
  where id = p_lease_id and owner_user_id = v_owner;

  -- Opening balance line (signed; positive = owed). type='opening' is exempt
  -- from the sign-discipline CHECK so a negative opening (credit) is allowed.
  insert into public.rent_charges (
    lease_id, owner_user_id, type, amount, period_start, due_date, description
  )
  values (
    p_lease_id, v_owner, 'opening', v_opening, p_start_date, p_start_date,
    'Opening balance'
  );

  -- QA 2026-11-29 F38: the rent already due from the start date shows now,
  -- not after the nightly run.
  perform public.generate_lease_rent_charges(p_lease_id);
end;
$function$;

alter table public.bank_transactions add column forgotten boolean not null default false;
comment on column public.bank_transactions.forgotten is
	'The owner removed the payer this deposit taught. The deposit stays matched.';
comment on column public.bank_transactions.ignored is
	'The owner said this row is not one to record. With forgotten, the only columns they may change.';
grant update (forgotten) on table public.bank_transactions to authenticated;
update public.bank_transactions as t set forgotten = true
where exists (
	select 1 from public.bank_matches as m where m.transaction_id = t.id and m.forgotten
);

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

drop function public.forget_bank_payer(uuid[], uuid);
create function public.forget_bank_payer(p_transaction_ids uuid[])
returns void
language sql
set search_path = ''
as $function$
	update public.bank_transactions set forgotten = true
	where id = any (p_transaction_ids) and owner_user_id = (select auth.uid());
$function$;
revoke all on function public.forget_bank_payer(uuid[]) from public, anon, authenticated;
grant execute on function public.forget_bank_payer(uuid[]) to authenticated;

drop policy bank_matches_update_owner on public.bank_matches;
alter table public.bank_matches drop column forgotten;

create or replace function public.get_bank_withdrawals()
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

create or replace function public.match_bank_withdrawal(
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

delete from public.bank_expense_matches as m using public.bank_expense_matches as first
where first.transaction_id = m.transaction_id and first.expense_id < m.expense_id;
drop index public.idx_bank_expense_matches_transaction;
alter table public.bank_expense_matches drop constraint bank_expense_matches_pkey;
alter table public.bank_expense_matches add primary key (transaction_id);
alter table public.bank_expense_matches
	add constraint bank_expense_matches_expense_id_key unique (expense_id);
comment on table public.bank_expense_matches is
	'The expense a bank withdrawal was, as its owner confirmed. A match whose expense is deleted no longer counts. Written only by match_bank_withdrawal and undo_bank_match.';
