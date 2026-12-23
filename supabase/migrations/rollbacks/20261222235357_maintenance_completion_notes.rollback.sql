-- Undoes maintenance_completion_notes. Drops every note already written.
alter table public.maintenance_requests
  drop column if exists completion_notes;
