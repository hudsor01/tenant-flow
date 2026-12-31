-- =============================================================================
-- One receipt split across properties (phase 77, RECEIPT-02 and RECEIPT-03)
-- =============================================================================
-- Each part of a split receipt is an ordinary expense on its own property, so
-- every report that reads expenses already counts it there. expenses.split_id
-- only says which expenses came from the same receipt, so its photo, stored
-- under one of them, can be shown on all of them.
--
-- - The browser saves a receipt's parts in one INSERT, so all of them are saved
--   or none is. The existing policies and triggers check each row.
-- - A part is a one-off expense: it belongs to no recurring expense and no
--   maintenance request. Deleting a request deletes its expenses and their
--   documents, which would take the receipt away from the other parts.
-- - authenticated has table-wide INSERT and UPDATE on expenses, so the column
--   needs no grant of its own.
--
-- ROLLBACK: rollbacks/<version>_expense_receipt_split.rollback.sql.
-- =============================================================================

alter table public.expenses add column split_id uuid;
comment on column public.expenses.split_id is
	'Shared by the expenses one receipt was split into; null for any other expense.';

alter table public.expenses add constraint expenses_split_is_one_off check (
	split_id is null or (recurrence_id is null and maintenance_request_id is null)
);

create index idx_expenses_split_id on public.expenses using btree (split_id)
	where split_id is not null;
