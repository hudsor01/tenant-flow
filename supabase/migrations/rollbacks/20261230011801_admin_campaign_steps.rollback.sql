-- Rolls back admin_campaign_steps. It only reads, so no data is lost; the
-- campaigns page then shows a load error in that one part.
drop function public.get_admin_campaign_steps(integer);
