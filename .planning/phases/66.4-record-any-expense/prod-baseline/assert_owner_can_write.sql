CREATE OR REPLACE FUNCTION public.assert_owner_can_write()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.owner_can_write() then
    raise exception 'Your plan is inactive. Choose a plan to add new records.'
      using errcode = '42501', hint = 'subscription_inactive';
  end if;
  return true;
end;
$function$

