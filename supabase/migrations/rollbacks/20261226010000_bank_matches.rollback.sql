-- Rollback of *_bank_matches.sql. Rent payments its matches recorded stay on
-- the ledger; what each deposit was matched to, or ignored as, is lost.
drop trigger if exists bank_imports_keep_matched on public.bank_imports;
drop function if exists public.bank_import_keep_matched();
drop function if exists public.undo_bank_match(uuid, date);
drop function if exists public.match_bank_deposit(uuid, uuid[], jsonb);
drop function if exists public.get_bank_deposits();
drop function if exists public.bank_transaction_is_matched(uuid);
drop table if exists public.bank_matches;
drop policy if exists bank_transactions_update_owner on public.bank_transactions;
alter table public.bank_transactions drop column if exists ignored;
