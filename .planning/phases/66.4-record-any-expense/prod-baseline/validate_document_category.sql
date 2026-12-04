CREATE OR REPLACE FUNCTION public.validate_document_category()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
    if NEW.document_type is null or NEW.owner_user_id is null then
        return NEW;
    end if;
    if not exists (
        select 1 from public.document_categories
        where owner_user_id = NEW.owner_user_id
          and slug = NEW.document_type
    ) then
        raise exception 'document_type % is not a valid category for owner %', NEW.document_type, NEW.owner_user_id
            using
                errcode = '23514',
                detail = 'Slugs must be lowercase-snake_case (matching ^[a-z0-9_]+$, 1-50 chars) AND exist in document_categories for this owner. Add the category via Phase-66 settings, or use one of the seven seeded defaults.';
    end if;
    return NEW;
end;
$function$

