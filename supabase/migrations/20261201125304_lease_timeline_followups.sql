-- =============================================================================
-- Lease timeline follow-ups to 20261201004013 (PR #1142 review)
-- =============================================================================
-- 1. get_lease_ledger returns each entry's created_at. A charge reversal
--    copies the reversed charge's period_start, so its entry_date is the
--    original charge's date; a receipt reversal's is current_date in UTC.
--    The lease timeline dates a reversal by when it was made, so it needs the
--    row's own timestamp. The body is production's (pg_get_functiondef,
--    2026-12-01) with one key added to the object; the ordering, the access
--    check and the grants are unchanged (CREATE OR REPLACE keeps the ACL).
--
-- 2. log_lease_lifecycle_activity trims the property name and unit number the
--    way the app's formatUnitLabel does (String.prototype.trim: tab, LF, VT,
--    FF, CR, space, NBSP, U+1680, U+2000-U+200A, U+2028, U+2029, U+202F,
--    U+205F, U+3000, U+FEFF). btrim strips spaces only, so a unit number
--    imported as "4B<TAB>" or "<NBSP>4B" was described without its "Unit"
--    prefix. The rest of the body is 20261201004013's, which is production's.
--    The CASE (and so the titles lease-lifecycle-activity-parity.test.ts
--    pins) is unchanged.
--
-- The regex escapes are ASCII text, so this file stays pure ASCII.

create or replace function public.get_lease_ledger(p_lease_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_owner  uuid := (select auth.uid());
  v_grace  integer;
  v_result jsonb;
begin
  select greatest(coalesce(l.grace_period_days, 0), 0)
    into v_grace
    from public.leases l
   where l.id = p_lease_id and l.owner_user_id = v_owner;

  if not found then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  with entries as (
    select
      c.id                                       as id,
      'charge'::text                             as kind,
      c.type                                     as type,
      c.amount                                   as amount,
      coalesce(c.period_start, c.created_at::date) as entry_date,
      c.due_date                                 as due_date,
      c.due_date + v_grace                       as late_after,
      c.description                              as description,
      null::text                                 as method,
      c.reverses_id                              as reverses_id,
      null::uuid                                 as charge_id,
      coalesce(
        (select sum(rr.amount) from public.rent_receipts rr
          where rr.charge_id = c.id
            and rr.owner_user_id = v_owner),
        0)                                       as receipts_sum,
      c.created_at                               as created_at
    from public.rent_charges c
    where c.lease_id = p_lease_id
      and c.owner_user_id = v_owner
    union all
    select
      r.id                                       as id,
      'receipt'::text                            as kind,
      null::text                                 as type,
      r.amount                                   as amount,
      r.received_date                            as entry_date,
      null::date                                 as due_date,
      null::date                                 as late_after,
      r.description                              as description,
      r.method                                   as method,
      r.reverses_id                              as reverses_id,
      r.charge_id                                as charge_id,
      null::numeric                              as receipts_sum,
      r.created_at                               as created_at
    from public.rent_receipts r
    where r.lease_id = p_lease_id
      and r.owner_user_id = v_owner
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',           e.id,
        'kind',         e.kind,
        'type',         e.type,
        'amount',       e.amount,
        'entry_date',   e.entry_date,
        'due_date',     e.due_date,
        'late_after',   e.late_after,
        'description',  e.description,
        'method',       e.method,
        'reverses_id',  e.reverses_id,
        'charge_id',    e.charge_id,
        'receipts_sum', e.receipts_sum,
        'created_at',   e.created_at
      )
      -- QA 2026-11-29 F39: the opening line first, then by date, so each
      -- row's running balance builds on what was owed when tracking began.
      order by (e.kind = 'charge' and e.type = 'opening' and e.reverses_id is null) desc,
               e.entry_date asc,
               e.created_at asc
    ),
    '[]'::jsonb
  ) into v_result
  from entries e;

  return v_result;
end;
$function$;

create or replace function public.log_lease_lifecycle_activity()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
as $function$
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
  v_property := nullif(regexp_replace(v_property, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g'), '');
  v_unit := nullif(regexp_replace(v_unit, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g'), '');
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
$function$;
