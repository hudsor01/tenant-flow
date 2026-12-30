# Phase 69: Compliance and key-date tracking

Started 2026-12-27, ahead of phase 68, whose wording needs a lawyer's review before it can merge.

## Decided
- One row per obligation on a property: insurance, license or registration, property tax, inspection, other (needs a name).
- `due_date` is the next date. Repeats every 1, 3, 6, 12, 24 or 36 months, or not at all.
- "Mark done" moves a repeating date to its next occurrence that has not passed, and closes a one-off. The 31st comes back after a short month.
- A date can link one file already in that property's documents.
- No legal claims: TenantFlow tracks dates the owner enters and never says what the law requires.

## Plans, one PR each
- [x] 69-01: the table, the Key dates card on a property, and upcoming dates across all properties (COMPLY-01)
- [x] 69-02: reminders 30, 7 and 1 days ahead, in the app and by email, once each, honoring opt-outs (COMPLY-02); the same deploy adds key dates to the account data download, which the help article says leaves them out until then
