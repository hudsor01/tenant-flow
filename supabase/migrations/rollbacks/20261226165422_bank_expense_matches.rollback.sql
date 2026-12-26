-- Rollback of *_bank_expense_matches.sql. Expenses its matches recorded stay;
-- what each withdrawal was matched to is lost. The three functions go back to
-- *_bank_matches.sql, word for word.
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
	);
$function$;
comment on function public.bank_transaction_is_matched(uuid) is
	'True while a payment matched to this bank row still stands. Runs as the caller.';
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
	update public.bank_transactions set ignored = false where id = p_transaction_id;
end;
$function$;
comment on function public.undo_bank_match(uuid, date) is
	'Sends one of the caller''s bank deposits back to review: reverses the payments its match recorded, and leaves alone those the owner had recorded.';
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
		raise exception 'Undo the deposits you matched from this file first.' using errcode = '22023';
	end if;
	return old;
end;
$function$;
drop function if exists public.match_bank_withdrawal(uuid, uuid, uuid, uuid, text, text);
drop function if exists public.get_bank_withdrawals();
drop table if exists public.bank_expense_matches;
