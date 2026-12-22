-- LEFT-03: completing a maintenance request asks for a note. Its cost is an
-- expense on the request (spend is the request's expenses), so only the note
-- needs a column. RLS and the table grants already cover it. The length check
-- matches VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH.
alter table public.maintenance_requests
  add column if not exists completion_notes text
  constraint maintenance_requests_completion_notes_length
  check (char_length(completion_notes) <= 2000);

comment on column public.maintenance_requests.completion_notes is
  'What the owner noted when completing the request. The cost is an expense linked to the request, never a column here.';
