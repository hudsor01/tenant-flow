-- Rollback of 20261213224419_leases_set_updated_at.sql: lease writes stop
-- stamping updated_at.

drop trigger if exists set_leases_updated_at on public.leases;
