-- One JavaScript-equivalent trim for unit numbers and property names
-- (UNIT-01, UNIT-02).
--
-- Before: units.unit_number and properties.name were stored as written. The
-- app trims in its forms, but bulk imports and direct PostgREST writes do not
-- have to, and the units uniqueness index keyed on lower(btrim(unit_number)).
-- btrim strips spaces only, so "4B" and "4B<TAB>" (or "4B<NO-BREAK SPACE>")
-- could both exist on one property. The 25-code-point trim class was also
-- hand-copied four times in log_lease_lifecycle_activity (20261201125304).
--
-- After:
--   1. public.js_trim(text) trims exactly the 25 code points JavaScript's
--      String.prototype.trim trims (U+0009-000D, 0020, 00A0, 1680, 2000-200A,
--      2028, 2029, 202F, 205F, 3000, FEFF; not U+0085, 180E or 200B).
--      lease-lifecycle-activity-parity.test.ts derives that set from
--      JavaScript and compares it with this function's class.
--   2. Existing rows are trimmed, behind a guard that aborts the migration if
--      trimming would give two units on one property the same number.
--   3. BEFORE INSERT OR UPDATE triggers store units.unit_number and
--      properties.name trimmed. normalize_property_name sorts before
--      properties_search_vector_trigger, so the search vector is built from
--      the trimmed name (same-event triggers fire in name order).
--   4. units_property_unit_number_key is rebuilt on
--      (property_id, lower(public.js_trim(unit_number))) under the SAME name:
--      `UNIQUE_CONSTRAINT_MESSAGES` in src/lib/mutation-error-handler.ts maps
--      it to "This property already has a unit with that number.", and
--      tests/integration/rls/units-unique-number.test.ts matches it.
--   5. log_lease_lifecycle_activity trims through public.js_trim.
--
-- Prod check before writing (2026-12-01, re-run 2026-12-02): 26 units (0
-- inactive), 17 properties, 0 untrimmed unit numbers, 0 untrimmed property
-- names, 0 NULL or blank-after-trim unit numbers, 0 collisions the backfill
-- would create (across all statuses and among non-inactive units).
--
-- Grants: js_trim is EXECUTE-granted to authenticated and service_role and
-- revoked from public and anon. Postgres checks EXECUTE on every function in
-- an index expression as the writing role, so without the grant every owner's
-- unit insert would fail with 42501. It is a pure, immutable, security-invoker
-- string function, so the grant exposes nothing.
--
-- A change to js_trim's body requires
-- `reindex index public.units_property_unit_number_key;` in the same
-- migration: the index holds keys computed by the old body.
--
-- The regex escapes are ASCII text, so this file stays pure ASCII.

create function public.js_trim(p_value text)
  returns text
  language sql
  immutable
  strict
  parallel safe
  set search_path = ''
as $$
  select pg_catalog.regexp_replace(p_value, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g')
$$;

comment on function public.js_trim(text) is
  'Trims exactly the code points JavaScript''s String.prototype.trim trims. units_property_unit_number_key indexes it: a body change requires reindex index public.units_property_unit_number_key.';

revoke all on function public.js_trim(text) from public, anon;
grant execute on function public.js_trim(text) to authenticated, service_role;

-- Stop, never merge: two units that would share a trimmed number abort here,
-- before any row changes.
do $$
begin
  if exists (
    select 1
      from public.units
     where unit_number is not null
     group by property_id, lower(public.js_trim(unit_number))
    having count(*) > 1
  ) then
    raise exception 'js_trim backfill would merge unit numbers on one property; resolve the duplicates first';
  end if;
end $$;

update public.units
   set unit_number = public.js_trim(unit_number)
 where unit_number is distinct from public.js_trim(unit_number);

update public.properties
   set name = public.js_trim(name)
 where name is distinct from public.js_trim(name);

create or replace function public.normalize_unit_number()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  new.unit_number := public.js_trim(new.unit_number);
  return new;
end;
$$;

revoke all on function public.normalize_unit_number() from public, anon, authenticated;

drop trigger if exists normalize_unit_number on public.units;
create trigger normalize_unit_number
  before insert or update of unit_number on public.units
  for each row
  execute function public.normalize_unit_number();

create or replace function public.normalize_property_name()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  new.name := public.js_trim(new.name);
  return new;
end;
$$;

revoke all on function public.normalize_property_name() from public, anon, authenticated;

drop trigger if exists normalize_property_name on public.properties;
create trigger normalize_property_name
  before insert or update of name on public.properties
  for each row
  execute function public.normalize_property_name();

drop index public.units_property_unit_number_key;
create unique index units_property_unit_number_key
  on public.units (property_id, lower(public.js_trim(unit_number)))
  where status <> 'inactive';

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

  -- Trimmed by public.js_trim, which trims exactly what JavaScript's
  -- String.prototype.trim trims (formatUnitLabel).
  v_property := nullif(public.js_trim(v_property), '');
  v_unit := nullif(public.js_trim(v_unit), '');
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

revoke all on function public.log_lease_lifecycle_activity() from public, anon, authenticated;
