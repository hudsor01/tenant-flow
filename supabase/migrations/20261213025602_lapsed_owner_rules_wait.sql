-- =============================================================================
-- Issue #1158: a lapsed owner's recurring expenses wait for their plan
-- =============================================================================
-- Phase 66.4 decided (C-2) that generate_recurring_expenses keeps adding a
-- lapsed owner's recurring entries: the cost really occurs, rent charges
-- keep generating, and the generator could not check the plan (it ran
-- through owner_can_write, which reads auth.uid(), NULL under pg_cron). The
-- owner reversed C-2 on 2026-12-12 (issue #1158): a lapsed owner adds no
-- records (QA 2026-11-28 B-01: owner_can_write, its RESTRICTIVE insert
-- policies, create_expense_recurrence's assert_owner_can_write), so neither
-- do their rules.
--
-- owner_plan_admits(user) is the plan check for any user; owner_can_write()
-- is now that check for the caller, with the same result. The generator
-- takes only the rules of an owner it admits. A waiting rule keeps its
-- next_due_date, so the first run after the owner's plan returns adds each
-- occurrence missed meanwhile, each on its own date: nothing is lost.
--
-- The generator's body is production's (20261205235421) with only that
-- condition added, and its comment says so. No table, policy or job
-- changes; owner_can_write keeps its grant (authenticated) and
-- owner_plan_admits is executable by no client role.

-- -----------------------------------------------------------------------------
-- 1. The plan check, for any user
-- -----------------------------------------------------------------------------
create function public.owner_plan_admits(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  -- Mirrors PROXY_ADMITTED_SUBSCRIPTION_STATUSES (src/lib/routes/private-routes.ts).
  select coalesce(
    (
      select u.is_admin
        or coalesce(u.subscription_status in ('active', 'trialing', 'past_due'), false)
      from public.users u
      where u.id = p_user_id
    ),
    false
  );
$function$;

comment on function public.owner_plan_admits(uuid) is
  'True when the user is an admin or has a subscription_status the proxy admits (active, trialing, past_due; PROXY_ADMITTED_SUBSCRIPTION_STATUSES in src/lib/routes/private-routes.ts); false for no such user. owner_can_write() for the caller, and generate_recurring_expenses for a rule''s owner (QA 2026-11-28 B-01; issue #1158). No client role may execute it.';

revoke all on function public.owner_plan_admits(uuid) from public, anon, authenticated, service_role;

create or replace function public.owner_can_write()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select public.owner_plan_admits((select auth.uid()));
$function$;

comment on function public.owner_can_write() is
  'True when the caller (auth.uid()) is an admin or has a subscription_status the proxy admits (owner_plan_admits: active, trialing, past_due; PROXY_ADMITTED_SUBSCRIPTION_STATUSES in src/lib/routes/private-routes.ts). False for no caller. QA 2026-11-28 B-01.';

-- -----------------------------------------------------------------------------
-- 2. The generator: a lapsed owner's rules wait
-- -----------------------------------------------------------------------------
create or replace function public.generate_recurring_expenses()
returns integer
language plpgsql
volatile
security definer
set search_path to 'public'
as $function$
declare
  v_rule      public.expense_recurrences;
  v_step      integer;
  v_last      date;
  v_n         integer;
  v_date      date;
  v_rows      integer;
  v_rule_rows integer;
  v_inserted  integer := 0;
  v_failed    integer := 0;
  v_failures  jsonb := '[]'::jsonb;
begin
  for v_rule in
    select r.*
      from public.expense_recurrences r
      join public.properties p on p.id = r.property_id
     where r.active
       -- UTC day on purpose (66.3.1 DATE-03): generates through the current
       -- UTC day (cron generate-recurring-expenses, 05:15 UTC). Each
       -- expense_date comes from the rule's first date and frequency, never
       -- the run day, so no entry date is wrong. An entry appears up to one
       -- evening early for a Central owner (05:15 UTC is 23:15 CST the day
       -- before), as next month's rent charge does.
       and r.next_due_date <= current_date
       and (r.end_date is null or r.next_due_date <= r.end_date)
       and p.status <> 'inactive'
       -- B-01 (issue #1158, replacing C-2): a lapsed owner adds no records,
       -- so neither do their rules. next_due_date stays, so the first run
       -- after the owner's plan returns adds each occurrence missed
       -- meanwhile, each on its own date.
       and public.owner_plan_admits(r.owner_user_id)
       and not exists (
             select 1
               from public.units u
              where u.id = r.unit_id
                and u.status = 'inactive')
     order by r.id
     limit 10000
       for update of r skip locked
  loop
    begin
      v_step := case v_rule.frequency
                  when 'monthly' then 1
                  when 'quarterly' then 3
                  when 'yearly' then 12
                end;
      v_last := least(current_date, coalesce(v_rule.end_date, current_date));

      -- The occurrence index of next_due_date: whole months from the first
      -- date's month, divided by the step (never below the first occurrence).
      v_n := greatest(
        ((extract(year from v_rule.next_due_date)::integer
          - extract(year from v_rule.start_date)::integer) * 12
         + extract(month from v_rule.next_due_date)::integer
         - extract(month from v_rule.start_date)::integer) / v_step,
        0);

      v_rule_rows := 0;
      loop
        v_date := public.expense_occurrence_date(v_rule.start_date, v_step, v_n);
        exit when v_date > v_last;
        -- Never before next_due_date, even if it was set off the schedule.
        if v_date >= v_rule.next_due_date then
          insert into public.expenses (
            owner_user_id, property_id, unit_id, category, vendor_name, amount,
            description, expense_date, recurrence_id, status
          )
          values (
            v_rule.owner_user_id, v_rule.property_id, v_rule.unit_id, v_rule.category,
            v_rule.vendor_name, v_rule.amount, v_rule.description, v_date, v_rule.id, 'active'
          )
          on conflict (recurrence_id, expense_date) where recurrence_id is not null do nothing;
          get diagnostics v_rows = row_count;
          v_rule_rows := v_rule_rows + v_rows;
        end if;
        v_n := v_n + 1;
      end loop;

      update public.expense_recurrences
         set next_due_date = v_date
       where id = v_rule.id;

      v_inserted := v_inserted + v_rule_rows;
    exception when others then
      -- The rule's entries and its next_due_date update are rolled back; it is
      -- retried on the next run. Every other rule keeps its entries.
      raise warning 'generate_recurring_expenses: skipped rule % (SQLSTATE %): %',
        v_rule.id, sqlstate, sqlerrm;
      v_failed := v_failed + 1;
      if v_failed <= 100 then
        v_failures := v_failures || jsonb_build_array(jsonb_build_object(
          'rule_id', v_rule.id,
          'owner_user_id', v_rule.owner_user_id,
          'sqlstate', sqlstate,
          'message', sqlerrm));
      end if;
    end;
  end loop;

  -- One row per run that skipped a rule, never one per rule: a fixed message
  -- per rule would trip notify_critical_error's same-message spike alert once
  -- for every rule past the tenth. Its own block, so a failure to log cannot
  -- undo the rules that did generate.
  if v_failed > 0 then
    begin
      insert into public.user_errors (error_type, error_code, error_message, context)
      values (
        'application',
        'RECURRING_EXPENSE_FAILURE',
        format('generate_recurring_expenses skipped %s recurring expense rule(s)', v_failed),
        jsonb_build_object(
          'job', 'generate-recurring-expenses',
          'failed', v_failed,
          'inserted', v_inserted,
          'rules', v_failures
        )
      );
    exception when others then
      raise warning 'generate_recurring_expenses: could not log % skipped rule(s): %', v_failed, sqlerrm;
    end;
  end if;

  return v_inserted;
end;
$function$;

comment on function public.generate_recurring_expenses() is
  'pg_cron job (05:15 UTC daily, after generate-rent-charges at 05:00): inserts each due occurrence of every active recurring expense rule as an expenses row, from next_due_date (never start_date) up to the UTC day (66.3.1 DATE-03) and the rule''s end_date, then advances next_due_date. Skips stopped rules, rules past end_date, rules on soft-deleted properties, rules on soft-deleted units and the rules of an owner whose plan has lapsed (owner_plan_admits; issue #1158, replacing C-2), whose missed occurrences the first run after the plan returns adds, each on its own date. Each rule runs in its own subtransaction: a rule whose insert or update raises is skipped (nothing of it kept, retried next run), logged with RAISE WARNING, and the run writes one user_errors row (error_code RECURRING_EXPENSE_FAILURE) listing up to 100 skipped rules, and the other rules still generate. Idempotent via the (recurrence_id, expense_date) unique index + on conflict do nothing, so a deleted entry is never re-created. Batches of 10000 with FOR UPDATE SKIP LOCKED. service_role-only. Returns the count inserted.';
