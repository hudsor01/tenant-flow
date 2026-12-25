-- Rollback of *_deposit_totals.sql. Read-only function: no data is lost. Roll
-- the app back first, since the three financial statements call it.
drop function if exists public.get_deposit_totals(date);
