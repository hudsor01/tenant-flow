-- Rolls back admin_leads. It only reads, so no data is lost; take the
-- /admin/leads page out first, or it shows its load error.
drop function public.get_admin_leads(text, integer, integer);
