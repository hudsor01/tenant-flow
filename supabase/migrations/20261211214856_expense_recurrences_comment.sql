-- =============================================================================
-- Phase 66.4 review cycle 24: the recurring rules' table comment, corrected
-- =============================================================================
-- expense_recurrences' comment said each entry is "created when due and never
-- ahead", but generate_recurring_expenses generates through the current UTC
-- day on purpose (66.3.1 DATE-03, its own comment): the 05:15 UTC run is
-- 23:15 CST the evening before, so a Central owner's entry can appear up to
-- one evening early, dated their tomorrow (its date comes from the rule,
-- never the run day). The comment now says so. Comment only: no function,
-- table, grant, policy or job changes.

comment on table public.expense_recurrences is
  'Recurring expense rules (66.4 EXP-03, D-09). Each due occurrence becomes an ordinary expenses row with recurrence_id set, dated by the rule (its first date and frequency), never ahead of its due day as the run reads it: by create_expense_recurrence (catch-up to the owner day, first date at most 12 months back) and by the 05:15 UTC generate_recurring_expenses cron (from next_due_date through the current UTC day, 66.3.1 DATE-03, so for an owner west of UTC an entry can appear up to one evening before its date). Clients cannot insert rules or change frequency, start_date, next_due_date, owner or property (C-8), and cannot restart a stopped rule.';
