# Phase 66.5 deferred items

Out-of-scope findings logged by executors (not fixed in the plan that found them).

## From 66.5-12 (send-tenant-notice)

- **`_shared/resend.ts` logs recipients and subject on a failed send.** On a non-OK Resend response or a thrown fetch, `sendEmail` calls `captureWebhookError` with `recipients: params.to` and `subject: params.subject`, so console and Sentry receive the recipient address (and, for send-tenant-notice, a subject carrying the owner's name). This is shared behaviour used by every email-sending function, predating this phase. send-tenant-notice's own log and Sentry calls carry ids only (pinned by its contract test). A fix belongs in `resend.ts` (drop or hash `recipients`, drop `subject`) and would need every function that imports it redeployed.

## From 66.5-16 (rent roll data layer)

- **Unit, property and tenant writes do not refresh the rent roll.** The roll prints unit labels, property names and addresses, and tenant names, and lists every live unit (a new unit adds a Vacant row; a deleted unit or property drops rows). Plan 16 scoped the fan-out to ledger and lease writes, so after a unit/property/tenant create, edit or delete the roll can show the old label, name or unit set until its 5-minute staleTime (DETAIL) lapses. Fix: add `rentRollKeys.all` to the unit (`use-unit.ts`), property and tenant (`use-tenant-mutations.ts`) mutations that change those fields, with cases in `src/hooks/api/__tests__/rent-roll-lease-invalidation.test.tsx` (the `lease-expiring-invalidation.test.tsx` precedent covers the same writes for the ending-soon card).
