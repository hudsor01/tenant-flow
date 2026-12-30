-- Supabase Security Advisor, 2026-12-30: 40 warnings left after
-- _narrow_function_rights. Row level security already lets the caller do
-- everything these five do, so they run as the caller (SECURITY INVOKER)
-- instead of as the database owner. The bodies are unchanged, their own
-- checks included.
--
-- 1. is_admin() reads the caller's own users row (users_select_own).
-- 2. owner_can_write() asks owner_plan_admits() about the caller.
--    owner_plan_admits() runs as the caller too, so for any other account it
--    finds no row and answers false. generate_recurring_expenses() still calls
--    it as the database owner and still sees every account.
-- 3. bulk_import_create_lease() inserts a lease and its tenant row, both open
--    to the owner through the same policies as the lease form.
-- 4. reassign_document_category() and reorder_document_categories() change the
--    caller's own categories. Reordering needs UPDATE on sort_order; the
--    update policy holds it to the caller's own rows.
--
-- The 35 that still run as the database owner write what an owner cannot
-- write directly, or read private tables.

alter function public.is_admin() security invoker;

alter function public.owner_plan_admits(uuid) security invoker;
grant execute on function public.owner_plan_admits(uuid) to authenticated;
alter function public.owner_can_write() security invoker;

alter function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text, integer) security invoker;

grant update (sort_order) on table public.document_categories to authenticated;
alter function public.reassign_document_category(uuid, uuid) security invoker;
alter function public.reorder_document_categories(jsonb) security invoker;
