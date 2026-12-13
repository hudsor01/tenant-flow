-- leases.updated_at moves on every write (dashboard audit follow-up, 2026-12-13).
--
-- leases had no updated_at trigger, so a lease edited from the app, marked
-- signed on paper, activated by e-sign or terminated kept its creation time;
-- only expire_leases() set the column. set_updated_at() (16 tables already
-- use it) now stamps every UPDATE, whichever path writes the row.
--
-- Rollback: rollbacks/20261213230000_leases_set_updated_at.rollback.sql

create trigger set_leases_updated_at
  before update on public.leases
  for each row
  execute function public.set_updated_at();
