-- Rollback of _expense_receipt_split.sql: the parts stay as ordinary expenses,
-- and no longer say which receipt they share. Roll the app back first: it
-- selects split_id. Dropping the column drops its index and its check.
alter table public.expenses drop column split_id;
