# Phase 66.5 deferred items

Out-of-scope findings logged by executors (not fixed in the plan that found them).

## From 66.5-12 (send-tenant-notice)

- **`_shared/resend.ts` logs recipients and subject on a failed send.** On a non-OK Resend response or a thrown fetch, `sendEmail` calls `captureWebhookError` with `recipients: params.to` and `subject: params.subject`, so console and Sentry receive the recipient address (and, for send-tenant-notice, a subject carrying the owner's name). This is shared behaviour used by every email-sending function, predating this phase. send-tenant-notice's own log and Sentry calls carry ids only (pinned by its contract test). A fix belongs in `resend.ts` (drop or hash `recipients`, drop `subject`) and would need every function that imports it redeployed.
