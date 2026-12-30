-- Puts back what _five_more_functions_as_caller changed.

alter function public.is_admin() security definer;

alter function public.owner_can_write() security definer;
alter function public.owner_plan_admits(uuid) security definer;
revoke execute on function public.owner_plan_admits(uuid) from authenticated;

alter function public.bulk_import_create_lease(uuid, uuid, date, date, numeric, numeric, integer, text, text, integer) security definer;

alter function public.reassign_document_category(uuid, uuid) security definer;
alter function public.reorder_document_categories(jsonb) security definer;
revoke update (sort_order) on table public.document_categories from authenticated;
