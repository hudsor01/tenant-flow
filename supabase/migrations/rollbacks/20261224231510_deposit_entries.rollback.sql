-- Rollback of *_deposit_entries.sql. Drops every recorded deposit with the
-- table: export public.deposit_entries first if it holds rows.
drop function if exists public.reverse_deposit_entry(uuid, date);
drop function if exists public.record_deposit_received(uuid, numeric, date, text);
drop table if exists public.deposit_entries;
drop function if exists public.deposit_entries_append_only();
