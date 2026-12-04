# Phase 66.4 deferred items

## From 66.4-03 (M2): property hard delete can hit M1's trigger mid-cascade

Found while tracing cascades for M2; the trigger at fault is M1's (plan 02), so not fixed in 66.4-03.

**What happens.** A hard delete of a property fires one cascade per child foreign key. Postgres runs a row's RI triggers in trigger-name order (`RI_ConstraintTrigger_a_<oid>`, compared as text), and each cascade's own cascades run depth-first. If a child cascade issues an UPDATE on `expenses` after the property row is gone, `expenses_derive_and_check` (section c) finds no property for `new.property_id` and raises 42501 ("Cannot record an expense on a property owned by a different account"). The whole delete then fails.

Two paths can do this:
1. **M1, already there:** `units.property_id` cascade deletes the units, and `expenses_unit_id_fkey` (`on delete set null`) then updates every whole-property expense that names one of those units. The units FK dates from the base schema. Its OID has fewer digits than M1's expenses FK, so as text its trigger name can sort first.
2. **M2:** the `expense_recurrences.property_id` cascade deletes the rules, and `expenses_recurrence_id_fkey` (`on delete set null`) then updates their entries. If M2's trigger name sorts after M1's `expenses_property_id_fkey` (likely, because the OIDs are close), the expenses are already deleted and the delete works.

**Exposure.** The app never hard-deletes a property (it sets `status = 'inactive'`), and account deletion leaves `auth.users` in place. The integration teardowns either delete units before properties (`expenses.rls.test.ts` `destroyChain`) or own no unit-linked expense (`expense-readers.test.ts`, `rpc-auth.test.ts`). Admin SQL, or a future hard-delete feature, could hit it.

**Suggested fix (plan 02's file, before plan 13 applies M1).** In `expenses_derive_and_check`, on an UPDATE that keeps `property_id`, skip the owner check when the property row no longer exists (`tg_op = 'UPDATE' and new.property_id = old.property_id and not exists (select 1 from public.properties where id = new.property_id)` -> `return new`). This tolerates a vanished parent the way the trigger already tolerates a vanished request or unit. An INSERT, or an UPDATE that changes `property_id`, still meets the FK. Add a replay case: hard-delete a property that has a unit, a unit-linked property expense, and a rule with one entry, then expect state 00000.
