-- =============================================================================
-- Bank statement imports (phase 66.7 plan 02, BANK-03)
-- =============================================================================
-- The transactions an owner imports from their bank's CSV files, so plans 03
-- and 04 can match them to rent and expenses. No figure in the app reads them.
--
-- - bank_accounts: the owner's own name for an account, never its number, and
--   the columns they chose for its files.
-- - bank_imports: one file. bank_transactions: its rows, each with the line it
--   was on. Removing an import removes the rows it added.
-- - NO DUPLICATES: a row is its account, date, amount and description, and its
--   count among identical rows in the file. Two real $50 charges on one day
--   both stay, and an overlapping file adds only what is new.
-- - Owners read their own rows. import_bank_transactions is the only way in;
--   the only direct write is removing an import.
-- - PRIVACY: the file is not kept. Long numbers are cut to four digits in the
--   browser, and a description, account name or column name that still holds
--   eight digits in a row is refused. anonymize_deleted_user erases all three tables' rows.
-- - amount is numeric(10,2) DOLLARS: above zero for money in, below it for out.
--
-- ROLLBACK: rollbacks/<version>_bank_imports.rollback.sql.
-- =============================================================================

create table public.bank_accounts (
	id             uuid primary key default gen_random_uuid(),
	owner_user_id  uuid not null references public.users(id) on delete cascade,
	name           text not null
	               constraint bank_accounts_name_check
	               check (name = btrim(name) and char_length(name) between 1 and 60 and name !~ '[0-9]{8}'),
	columns        jsonb not null
	               constraint bank_accounts_columns_check
	               check (jsonb_typeof(columns) = 'object' and octet_length(columns::text) <= 8000
	                      and columns::text !~ '[0-9]{8}'),
	last_import_at timestamptz not null default now(),
	created_at     timestamptz not null default now()
);
create unique index uq_bank_accounts_owner_name
	on public.bank_accounts (owner_user_id, lower(name));

create table public.bank_imports (
	id            uuid primary key default gen_random_uuid(),
	owner_user_id uuid not null references public.users(id) on delete cascade,
	account_id    uuid not null references public.bank_accounts(id) on delete cascade,
	file_name     text not null
	              constraint bank_imports_file_name_check check (char_length(file_name) between 1 and 200),
	added         integer not null constraint bank_imports_added_check check (added >= 0),
	repeated      integer not null constraint bank_imports_repeated_check check (repeated >= 0),
	created_at    timestamptz not null default now()
);
create index idx_bank_imports_owner on public.bank_imports (owner_user_id, created_at desc);
create index idx_bank_imports_account on public.bank_imports (account_id);

create table public.bank_transactions (
	id            uuid primary key default gen_random_uuid(),
	owner_user_id uuid not null references public.users(id) on delete cascade,
	account_id    uuid not null references public.bank_accounts(id) on delete cascade,
	import_id     uuid not null references public.bank_imports(id) on delete cascade,
	line          integer not null constraint bank_transactions_line_check check (line > 0),
	posted_on     date not null constraint bank_transactions_posted_on_check check (isfinite(posted_on)),
	amount        numeric(10,2) not null constraint bank_transactions_amount_check check (amount <> 0),
	description   text not null
	              constraint bank_transactions_description_check
	              check (char_length(description) <= 500 and description !~ '[0-9]{8}'),
	occurrence    integer not null constraint bank_transactions_occurrence_check check (occurrence > 0),
	created_at    timestamptz not null default now(),
	constraint uq_bank_transactions_row unique (account_id, posted_on, amount, description, occurrence)
);
create index idx_bank_transactions_owner on public.bank_transactions (owner_user_id, posted_on desc);
create index idx_bank_transactions_import on public.bank_transactions (import_id);

comment on table public.bank_accounts is
	'An owner''s own name for a bank account, never its number, and the columns they chose for its files. Written only by import_bank_transactions.';
comment on table public.bank_imports is
	'One bank file an owner imported: how many rows it added and how many were already there. Deleting it deletes the rows it added.';
comment on table public.bank_transactions is
	'Rows of imported bank files, in dollars, money out below zero. Written only by import_bank_transactions. occurrence counts identical rows within a file, so none is added twice and none is lost.';

-- New public tables auto-grant authenticated SELECT/INSERT/UPDATE/DELETE.
alter table public.bank_accounts enable row level security;
alter table public.bank_imports enable row level security;
alter table public.bank_transactions enable row level security;
revoke all on table public.bank_accounts, public.bank_imports, public.bank_transactions
	from public, anon, authenticated;
grant select on table public.bank_accounts, public.bank_imports, public.bank_transactions
	to authenticated;
grant delete on table public.bank_imports to authenticated;

create policy bank_accounts_select_owner on public.bank_accounts
	for select to authenticated using (owner_user_id = (select auth.uid()));
create policy bank_imports_select_owner on public.bank_imports
	for select to authenticated using (owner_user_id = (select auth.uid()));
create policy bank_imports_delete_owner on public.bank_imports
	for delete to authenticated using (owner_user_id = (select auth.uid()));
create policy bank_transactions_select_owner on public.bank_transactions
	for select to authenticated using (owner_user_id = (select auth.uid()));

-- A file's rows as they are saved. The check before an import and the import
-- itself both read this, so they cannot disagree on what a repeat is.
create function public.bank_file_rows(p_rows jsonb)
returns table (line integer, posted_on date, amount numeric, description text, occurrence integer)
language sql
stable
set search_path = ''
as $function$
	select
		r.line, r.posted_on, r.amount, r.description,
		(row_number() over (
			partition by r.posted_on, r.amount, r.description order by r.line
		))::integer
	from (
		select
			f.line,
			f.date as posted_on,
			round(f.amount, 2) as amount,
			btrim(left(btrim(coalesce(f.description, '')), 500)) as description
		from jsonb_to_recordset(p_rows)
			as f(line integer, date date, amount numeric, description text)
	) as r;
$function$;

comment on function public.bank_file_rows(jsonb) is
	'A bank file''s rows, from an array of {line, date, amount, description}, with each one''s count among identical rows. Reads no table.';

create function public.get_repeated_bank_lines(p_account_id uuid, p_rows jsonb)
returns integer[]
language sql
stable
set search_path = ''
as $function$
	select coalesce(array_agg(f.line order by f.line), '{}')
	from public.bank_file_rows(p_rows) as f
	join public.bank_transactions as t
		on t.account_id = p_account_id
		and t.posted_on = f.posted_on
		and t.amount = f.amount
		and t.description = f.description
		and t.occurrence = f.occurrence;
$function$;

comment on function public.get_repeated_bank_lines(uuid, jsonb) is
	'The lines of a bank file that are already saved for the account. Runs as the caller, so RLS keeps it to their own rows.';

create function public.import_bank_transactions(
	p_account_name text,
	p_columns jsonb,
	p_file_name text,
	p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
	v_owner uuid := (select auth.uid());
	v_account uuid;
	v_import uuid;
	v_rows integer;
	v_added integer;
begin
	perform public.assert_owner_can_write();

	if p_rows is null or jsonb_typeof(p_rows) <> 'array'
		or jsonb_array_length(p_rows) not between 1 and 1000 then
		raise exception 'Import between 1 and 1,000 transactions at a time.' using errcode = '22023';
	end if;
	v_rows := jsonb_array_length(p_rows);
	if exists (
		select 1 from public.bank_file_rows(p_rows) as f
		where (f.line > 0
			and f.posted_on between date '1970-01-01' and current_date + 366
			and f.amount <> 0 and abs(f.amount) <= 99999999.99) is not true
	) then
		raise exception 'A transaction has no valid date or amount.' using errcode = '22023';
	end if;

	-- The update also holds the account's row, so two imports into one account
	-- run one after the other.
	insert into public.bank_accounts as a (owner_user_id, name, columns)
	values (v_owner, btrim(p_account_name), p_columns)
	on conflict (owner_user_id, lower(name))
		do update set columns = excluded.columns, last_import_at = now()
	returning a.id into v_account;

	insert into public.bank_imports (owner_user_id, account_id, file_name, added, repeated)
	-- Some banks name the file after the account number. Eight digits are a date.
	values (
		v_owner, v_account,
		left(regexp_replace(btrim(p_file_name), '[0-9]{5,}([0-9]{4})', 'x\1', 'g'), 200),
		0, v_rows
	)
	returning id into v_import;

	insert into public.bank_transactions
		(owner_user_id, account_id, import_id, line, posted_on, amount, description, occurrence)
	select v_owner, v_account, v_import, f.line, f.posted_on, f.amount, f.description, f.occurrence
	from public.bank_file_rows(p_rows) as f
	on conflict on constraint uq_bank_transactions_row do nothing;
	get diagnostics v_added = row_count;

	if v_added = 0 then
		delete from public.bank_imports where id = v_import;
	else
		update public.bank_imports
		set added = v_added, repeated = v_rows - v_added
		where id = v_import;
	end if;

	return jsonb_build_object('added', v_added, 'repeated', v_rows - v_added);
end;
$function$;

comment on function public.import_bank_transactions(text, jsonb, text, jsonb) is
	'Saves a bank file''s rows to the caller''s account of that name, creating it if new, and skips the rows it already has. p_rows is an array of 1 to 1,000 {line, date, amount, description}. Returns {added, repeated}. Refused on a lapsed plan.';

revoke all on function public.bank_file_rows(jsonb) from public, anon, authenticated;
revoke all on function public.get_repeated_bank_lines(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.import_bank_transactions(text, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.bank_file_rows(jsonb) to authenticated;
grant execute on function public.get_repeated_bank_lines(uuid, jsonb) to authenticated;
grant execute on function public.import_bank_transactions(text, jsonb, text, jsonb) to authenticated;

-- The live body, plus the bank_accounts delete.
CREATE OR REPLACE FUNCTION public.anonymize_deleted_user(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    raise exception 'Cannot delete account with active leases. Please end all leases first.';
  end if;

  update public.properties set status = 'inactive' where owner_user_id = p_user_id;
  -- Phase 66.4 (C-2): the departing owner's recurring expenses stop.
  update public.expense_recurrences set active = false where owner_user_id = p_user_id;
  update public.activity set description = '[deleted user activity]' where user_id = p_user_id;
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

  update public.users
  set full_name = '[deleted user]',
      email = '[deleted-' || p_user_id::text || ']',
      first_name = null,
      last_name = null,
      phone = null,
      avatar_url = null,
      status = 'inactive'
  where id = p_user_id;
end;
$function$;
revoke all on function public.anonymize_deleted_user(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_deleted_user(uuid) to service_role;
