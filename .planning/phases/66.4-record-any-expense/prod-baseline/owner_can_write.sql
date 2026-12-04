CREATE OR REPLACE FUNCTION public.owner_can_write()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Mirrors PROXY_ADMITTED_SUBSCRIPTION_STATUSES (src/lib/routes/private-routes.ts).
  select coalesce(
    (
      select u.is_admin
        or coalesce(u.subscription_status in ('active', 'trialing', 'past_due'), false)
      from public.users u
      where u.id = (select auth.uid())
    ),
    false
  );
$function$

