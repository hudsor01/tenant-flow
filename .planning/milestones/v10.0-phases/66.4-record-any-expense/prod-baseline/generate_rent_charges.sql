CREATE OR REPLACE FUNCTION public.generate_rent_charges()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return public.generate_lease_rent_charges(null);
end;
$function$

