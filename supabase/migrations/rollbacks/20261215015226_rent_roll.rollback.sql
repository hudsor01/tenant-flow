-- Rollback of 20261215015226_rent_roll.sql: get_rent_roll is new in phase 66.5,
-- so restoring production means dropping it. Nothing else depends on it in SQL.

drop function if exists public.get_rent_roll(date, date);
