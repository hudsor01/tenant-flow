CREATE OR REPLACE FUNCTION public.log_lease_lifecycle_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_title text;
  v_property text;
  v_unit text;
  v_description text;
begin
  v_title := case
    when new.lease_status = 'inactive' then null
    when old.lease_status = 'draft' and new.lease_status = 'pending_signature' then null
    when new.lease_status = 'terminated' and old.lease_status is distinct from 'terminated' then 'Lease terminated'
    when new.lease_status = 'expired' and old.lease_status is distinct from 'expired' then 'Lease expired'
    when new.lease_status = 'ended' and old.lease_status is distinct from 'ended' then 'Lease ended'
    when new.lease_status = 'active'
      and old.lease_status in ('active', 'expired', 'ended', 'terminated')
      and new.end_date is not null
      and (old.end_date is null or new.end_date > old.end_date) then 'Lease renewed'
    when new.lease_status = 'active' and old.lease_status is distinct from 'active' then 'Lease activated'
    when old.lease_status = 'pending_signature' and new.lease_status = 'draft' then 'Signature request cancelled'
    when old.end_date is distinct from new.end_date then 'Lease end date changed'
    else 'Lease status changed'
  end;

  if v_title is null then
    return new;
  end if;

  select p.name, u.unit_number
    into v_property, v_unit
    from units u
    left join properties p on p.id = u.property_id
   where u.id = new.unit_id;

  -- Trimmed as JavaScript's String.prototype.trim trims (formatUnitLabel):
  -- not btrim, which strips spaces only, and not \s, which also strips
  -- U+0085 where trim does not.
  v_property := nullif(regexp_replace(v_property, '^[\t\n\v\f\r    -     　﻿]+|[\t\n\v\f\r    -     　﻿]+$', '', 'g'), '');
  v_unit := nullif(regexp_replace(v_unit, '^[\t\n\v\f\r    -     　﻿]+|[\t\n\v\f\r    -     　﻿]+$', '', 'g'), '');
  if v_unit is not null
     and (v_unit ~ '^#?[0-9]'
          or (v_unit ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,5}$'
              and (v_unit ~ '[0-9]' or v_unit = upper(v_unit)))) then
    v_unit := 'Unit ' || v_unit;
  end if;

  if v_property is not null and v_unit is not null then
    v_description := v_property || ' ' || chr(183) || ' ' || v_unit;
  else
    v_description := coalesce(v_property, v_unit);
  end if;

  insert into activity (user_id, activity_type, entity_type, entity_id, title, description, created_at)
  values (new.owner_user_id, 'leases', 'lease', new.id, v_title, v_description, now());

  return new;
end;
$function$
