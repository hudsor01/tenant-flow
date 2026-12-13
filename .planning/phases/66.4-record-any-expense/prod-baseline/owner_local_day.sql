CREATE OR REPLACE FUNCTION public.owner_local_day(p_today date)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when p_today between current_date - 1 and current_date + 1 then p_today else current_date end
$function$

