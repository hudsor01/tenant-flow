-- Rolls back admin_campaign_results. It only reads, so no data is lost; take
-- the /admin/campaigns page out first, or it shows its load error.
drop function public.get_admin_campaign_results(integer);
