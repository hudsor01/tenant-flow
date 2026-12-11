CREATE OR REPLACE FUNCTION public.seed_default_document_categories(p_owner_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
    insert into public.document_categories (owner_user_id, slug, label, sort_order, is_default)
    values
        (p_owner_user_id, 'lease', 'Lease', 10, true),
        (p_owner_user_id, 'receipt', 'Receipt', 20, true),
        (p_owner_user_id, 'tax_return', 'Tax return', 30, true),
        (p_owner_user_id, 'inspection_report', 'Inspection report', 40, true),
        (p_owner_user_id, 'maintenance_invoice', 'Maintenance invoice', 50, true),
        (p_owner_user_id, 'insurance', 'Insurance', 60, true),
        (p_owner_user_id, 'other', 'Other', 70, true)
    on conflict (owner_user_id, slug) do nothing;
end;
$function$

