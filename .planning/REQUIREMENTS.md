# Requirements: TenantFlow v10.0 Claims Integrity + Canonical Feature Expansion

**Defined:** 2026-07-19
**Source:** 2026-07-19 full feature audit (3 parallel sweeps: app routes/UI, backend/data layer, marketing claims — cross-verified) + `.planning/research/` (STACK/FEATURES/ARCHITECTURE/PITFALLS/SUMMARY, all HIGH confidence, Next.js 16 idioms verified against official docs).
**Core Value:** Every claim sold on the marketing surface is delivered end-to-end in the product; the built-but-unshipped backend becomes user-facing features; the canonical landlord feature set ships within Next.js 16 idioms — extending, never violating, landlord-only / no-rent-facilitation / tenants-are-records positioning.

**Positioning invariants (every requirement must respect):** tenants/applicants NEVER get accounts; NO rent payment facilitation (ledger is record-keeping only); NO screening; no service worker with a fetch handler (permanent ban); no fabricated data; zero new npm runtime dependencies (research-verified — every feature rides an existing rail).

## v10 Requirements

### Track A — Claims Integrity

#### Renewal Reminder Delivery (REMIND)

- [x] **REMIND-01**: Growth/Max owner receives automated lease-renewal reminder emails, delivered in-house by a `send-lease-reminders` Edge Function draining `lease_reminders` on pg_cron (dead n8n hop `wf-lease-reminder` removed)
- [x] **REMIND-02**: Each reminder is delivered exactly once per (lease, reminder_type) — delivery-state column (`delivery_status`/`delivered_at`) added to `lease_reminders`, `FOR UPDATE SKIP LOCKED` drain, Resend Idempotency-Key
- [x] **REMIND-03**: Reminder delivery honors ALL suppression layers — `notification_settings` opt-out, `email_suppressions`, and the synthetic-CI-owner guard currently embedded in the `notify_n8n_lease_reminder` trigger (re-ported, not dropped)
- [x] **REMIND-04**: Delivery flip is gated on a backlog dry-run — queued `lease_reminders` backlog counted and expired/cleared before enabling sends (no reminder storm)
- [x] **REMIND-05**: Each delivered reminder also creates an in-app notification via the notification write path

#### Metering & Quotas (METER)

- [x] **METER-01**: Growth e-sign sends are metered at 25/month enforced race-safely (append-only `esign_events` + atomic count-and-insert RPC) at the `lease-signature` send path after `checkTierEntitlement`; Max is unlimited
- [x] **METER-02**: Owner sees current-month e-sign usage and receives an upgrade prompt when at/near the cap
- [x] **METER-03**: Owner sees storage usage vs plan quota in Settings, computed by RPC as `SUM((storage.objects.metadata->>'size')::bigint)` over the owner's objects across all buckets
- [x] **METER-04**: Uploads are soft-enforced against the plan quota with an upgrade prompt; existing over-quota owners are grandfathered (pre-launch over-quota population report gates enforcement; no retroactive lockout) *(On since 2026-12-29. First turned on in July with the owner's approval; the storage-metering test then switched it off in production on every CI run. No owner with a finite limit is over it.)*

#### Honesty (HONEST)

- [x] **HONEST-01**: SMS notification toggle removed from Settings (no SMS delivery infrastructure exists)
- [x] **HONEST-02**: Browser-push notification toggle removed (Web Push cut — requires a service worker; in-app notification center + email cover the need)
- [x] **HONEST-03**: Growth/Max support claims (phone support, dedicated account manager) confirmed by owner as operationally real, or pricing/marketing copy softened to match reality
- [x] **HONEST-04**: Marketing/pricing surfaces updated to truthfully reflect v10.0 capabilities as they ship (renewal reminders now real, e-sign metering real, storage quotas real, notification center, rent ledger, applications)
- [x] **HONEST-05**: No customer quote, count or result appears on the site unless a real customer gave it in writing

### Track B — Ship the Orphaned Backend

#### Notification Center (NOTIF)

- [x] **NOTIF-01**: `create_notification` write-path RPC + owner-scoped RLS exist on the `notifications` table (mirrors `sign_lease_with_token` atomic-insert pattern) — the shared write path all v10.0 features use
- [x] **NOTIF-02**: Owner sees a notification bell with unread count in the app-shell header (client island, TanStack Query `refetchInterval` 60s — no Supabase Realtime)
- [x] **NOTIF-03**: Owner can open a notification inbox and mark items read/unread including mark-all-read
- [x] **NOTIF-04**: Product events generate notifications (lease signed, renewal reminder sent, application received, maintenance created, digest sent)
- [x] **NOTIF-05**: Notifications have bounded retention via an archive-then-delete cleanup cron (3 AM window, consistent with existing retention jobs)

#### Activity Feed (ACT)

- [x] **ACT-01**: Owner sees a historical activity timeline on the dashboard sourced from the existing `activity` table / `get_user_dashboard_activities` RPC
- [x] **ACT-02**: One design pass disambiguates notification center (actionable, read/unread) from activity feed (historical timeline) so the two surfaces do not duplicate

#### Orphan Cleanup (CLEAN)

- [x] **CLEAN-01**: Orphaned `payout_events` table dropped (residual from demolished Stripe Connect payouts; archive-then-delete)
- [x] **CLEAN-02**: Dead `docuseal_document_url` column dropped from `leases` (DocuSeal integration fully replaced by token e-sign)

### Track C — Consolidation

#### Reporting Hub (RPTHUB)

- [x] **RPTHUB-01** *(amended 2026-07-30 — full separation)*: One unified reporting hub at `/reports` absorbs `/financials/*` **only**. It holds **statements + exports, ZERO charts** — no `recharts` / `ChartContainer` / `ResponsiveContainer` anywhere under `src/app/(owner)/reports/**`. **`/analytics/financial` is NOT absorbed**; all analytics stays at `/analytics` as a peer top-level nav entry. "Single navigation entry" applies to the reporting hub itself, not to a merged Reports+Analytics super-entry
- [x] **RPTHUB-02** *(amended 2026-07-30 — full separation)*: Every moved reporting URL (7 entries) permanently redirects (308, `next.config.ts` `redirects()`) — **six INTO the hub** (`/financials`, `/financials/balance-sheet`, `/financials/cash-flow`, `/financials/expenses`, `/financials/income-statement`, `/financials/tax-documents`) and **one OUT of it** (`/reports/analytics` → `/analytics/overview`, the opposite direction from every other redirect in this phase; it targets the concrete route because `/analytics` itself in-page-redirects there). No 404s, no proxy.ts involvement. Routes that are not moving emit no redirect: the 3 identity no-ops (`/reports`, `/reports/generate`, `/reports/year-end`) and **all 7 `/analytics/*` routes including `/analytics/financial`**, which is a destination, not a legacy URL
- [x] **RPTHUB-03**: Tier-gating on premium report exports (`export-report` `PREMIUM_REPORT_TYPES`) verified intact after consolidation — no route rewrite bypasses the gate
- [x] **RPTHUB-04**: E2E coverage exists for hub routes before legacy routes are removed

#### Documents Landing (DOCS)

- [x] **DOCS-01**: `/documents` renders a real landing page (vault + lease template builder + printable templates entry points) instead of a bare redirect

### Track D — Canonical Landlord Features

#### Rent Ledger (LEDGER)

- [x] **LEDGER-01**: Monthly rent charges auto-generate from active lease terms into `rent_charges` via pg_cron (dollars `numeric(10,2)`; the integer `leases.rent_amount` boundary converted exactly once at generation, no 100× regressions)
- [x] **LEDGER-02**: Owner can record a payment received against a charge into `rent_receipts` — date, amount, method label only (no payment rails); partial payments supported as discrete entries
- [x] **LEDGER-03**: Owner sees per-lease running balance (Σ charges − Σ receipts/credits) and unpaid-past-due charges flagged late
- [x] **LEDGER-04**: Ledger onboarding uses "track since" date + opening balance per lease (Stessa pattern — no history backfill required)
- [x] **LEDGER-05**: Owner can add manual charge/credit lines (late fee, other) — manual only, no auto-late-fee rules in v10
- [x] **LEDGER-06**: Ledger entries are append-only — corrections are reversal entries, never edits or deletes
- [x] **LEDGER-07**: Revenue analytics adopt a single revenue definition — dashboards/reports label lease-derived figures as scheduled and ledger figures as collected, with no double-counting
- [x] **LEDGER-08**: Collection-rate KPI restored to the dashboard from ledger actuals (the KPI v2.0 dropped for lack of honest data)

#### Rental Application Intake (APPLY)

- [x] **APPLY-01**: Owner can generate a shareable application link for a vacant unit — 256-bit token stored SHA-256-hashed, public `/apply/[token]` page (mirrors `/sign/[token]`; route added to proxy `PUBLIC_ROUTES`) *(As shipped: routes are gated by a deny-list, so there is no `PUBLIC_ROUTES` entry, and the owner can copy the link again, 66-CONTEXT D-03a.)*
- [x] **APPLY-02**: Applicant submits a standard application without an account via a `verify_jwt=false` Edge-Function-mediated insert (never anonymous RLS INSERT) with per-IP rate limit + honeypot; SSN is NOT collected
- [x] **APPLY-03**: Owner reviews applications per unit with status workflow (new / reviewing / approved / rejected)
- [x] **APPLY-04**: Approving an application converts the applicant into a tenant record with prefilled fields
- [x] **APPLY-05**: Applicant PII has a retention policy — auto-purge of non-converted applications after a defined window (cron) + cascade on owner GDPR deletion *(As shipped: anonymized in place after 730 days, not deleted.)*
- [x] **APPLY-06**: Screening responsibility is explicitly disclaimed on the application surface (FCRA duties sit with the landlord; TenantFlow performs no screening)

### Rate limiting (Phase 66.1 — inserted)

Discovered during Phase 66's review: every rate limit in the product had been a no-op for months. The Upstash free-tier database was reaped for inactivity, the tier allows only one database per account, and the failure was silent because the limiter sits in a different failure domain from the writes it guards — which is also why it was written to fail open.

- [x] **RATE-01**: Rate limiting is backed by the project's own Postgres via a SECURITY DEFINER `check_rate_limit` RPC, not a separate service. `_shared/rate-limit.ts` keeps its exported signature so all five deployed edge functions inherit the change with no call-site edits.
- [x] **RATE-02**: The limiter fails CLOSED. Because it now shares a failure domain with the write it guards, an unreachable database fails the write anyway — there is no fail-open branch left in which an outage can hide.
- [x] **RATE-03**: `/apply/[token]` has a genuine per-client rate-limit key. The RSC forwards the real client address authenticated by a constant-time shared-secret Bearer, and `getClientIp` trusts a forwarded address only when that secret validates; absent or invalid, it falls back to the connection address, so the path is non-regressive by construction. Closes deferred item D5.
- [x] **RATE-04**: A limiter outage is observable — the existing structured `rate_limit_error` event reaches Sentry, so the next failure is noticed rather than found by a code review months later.

### Styling layer canonical remediation (Phase 66.2 — inserted)

Found by the 2026-10-25 measured audit of the Tailwind v4 + shadcn/ui implementation (source package `.planning/tailwind-shadcn/`). Two defects are live for every visitor: light-mode `bg-secondary` renders pure magenta, and below 768px an unlayered global rule deforms Radix controls into 44×44 discs.

- [x] **UIC-01**: Every measured user-visible styling defect is fixed at its root:
  - light `--color-secondary` renders the intended pale blue;
  - below 48rem the touch-target rule is layered and scoped, so Radix role controls keep their geometry and buttons keep their own padding while 44px minimums hold;
  - Geist Mono renders for `font-mono` and `<code>`, and `<html>` and the global-error page render Roboto;
  - the Renew Lease dialog, the lease template preview and the admin blog review meet WCAG AA in both themes;
  - BorderBeam colors resolve.
- [x] **UIC-02**: `cn()` merges every custom theme key correctly. A custom font size is never dropped next to a text color, and custom leading, duration and spacing keys merge. The tailwind-merge key list is guarded against `globals.css` so it cannot drift.
- [x] **UIC-03**: Permanent guards compile the real CSS with Tailwind's own engine and fail on each defect class found:
  - invalid `oklch()`;
  - non-inline theme variables that reference other variables;
  - `@utility` names that shadow core utilities;
  - light-only color tokens;
  - tailwind-merge drift;
  - `@source` globs that match nothing;
  - dangling theme-variable references;
  - non-canonical first-party classes.

  The two tautological token tests are replaced.
- [x] **UIC-04**: Dead and misleading styling code is removed:
  - Tailwind scans only `src/`;
  - `globals.css` carries zero dead theme variables, custom properties, `@utility` rules, keyframes or class selectors;
  - `dashboard.css` is folded into the single build and deleted;
  - false comments and line-number citations are corrected;
  - theme values that duplicate Tailwind's defaults are removed, with rule-level parity proof.
- [x] **UIC-05**: The token layer follows the canonical shadcn/ui structure: semantic variables in `:root`/`.dark`, exposed through `@theme inline`. Every color token's computed light and dark value is unchanged.
- [x] **UIC-06**: First-party code uses only canonical Tailwind v4 classes, as defined by Tailwind's own canonicalizer.
- [x] **UIC-07**: Vendored shadcn/ui components track the new-york-v4 registry:
  - each intentional local customization is preserved and documented;
  - every live defect the component audit claims is verified and, if real, fixed;
  - registry derivatives outside shadcn (BlurFade, BorderBeam, GridPattern, LoadingSpinner) are fixed.
- [x] **UIC-08**: The owner dashboard uses the canonical shadcn/ui Sidebar: brand `--sidebar-*` tokens, an `lg` breakpoint, offcanvas collapse with persisted state, and a mobile Sheet with Radix focus management. It preserves:
  - locked decisions 56 D-07, 56 D-24 and 65 D-08–D-10;
  - exactly one `<main id="main-content">`;
  - label-in-name;
  - zero axe AA violations.

#### Tenant Communication Log (COMMS)

- [x] **COMMS-01**: Owner can log a communication (note / call summary) on a tenant record with timestamp and type
- [x] **COMMS-02**: Owner can send an email to a tenant from the app via the Resend rail, auto-logged to the communication history (suppression-honoring)
- [x] **COMMS-03**: Tenant detail shows the full communication history chronologically

#### Compliance & Key Dates (COMPLY)

- [x] **COMPLY-01**: Owner can track key dates per property (insurance expiry, license/registration renewal, property tax, inspection cadence)
- [x] **COMPLY-02**: Upcoming key dates trigger reminders through the shared reminder rail (email + in-app, exactly-once, suppression-honoring)

#### Schedule E Expense Intelligence (TAX)

- [x] **TAX-01**: Expense categories map to the canonical Schedule E line set (lines 5–19, Stessa/Landlord Studio-aligned)
- [x] **TAX-02**: Owner can attach a receipt photo to an expense (existing upload rail; counts toward storage quota) — delivered by EXP-04 (Phase 66.4)
- [x] **TAX-03**: Owner can export a Schedule E-grouped annual report through the reporting hub export rails
- [x] **TAX-04**: Expense money semantics reconciled — prod `expenses.amount` integer vs `numeric(10,2)` convention resolved at schema time with exact conversion (no 100× class regressions)

#### Owner Digest (DIGEST)

- [x] **DIGEST-01**: Owner receives a monthly email digest (occupancy, collected vs scheduled rent from the ledger, expiring leases, open maintenance), opt-out via notification settings
- [x] **DIGEST-02**: Digest generation is per-owner batched on the pg_cron → Edge Function → Resend rail with exactly-once delivery and suppression honoring

#### Unit Turnover (TURN)

- [x] **TURN-01**: Owner can start a turnover for a unit that chains move-out inspection → maintenance requests auto-drafted from flagged rooms
- [x] **TURN-02**: Turnover produces a deposit-deduction worksheet from inspection findings, saved to the document vault
- [x] **TURN-03**: Turnover completes into unit-ready status with an optional next step (new lease or application link)

### Landlord money and lease fixes (Phases 66.3–66.7 — inserted 2026-11-30)

Source: product audit of the app, 2026-11-30 (owner-approved scope). Out of scope stays out: no tenant logins, no rent collection or payment facilitation, no applicant screening, no bank connections.

- [x] **FIX-01**: The lease Terms tab renders no stray "0" for zero-valued terms
- [x] **FIX-02**: The lease Timeline dates events correctly and shows signature, renewal, termination and ledger events
- [x] **FIX-03**: The analytics overview shows "Unchanged" for an unchanged figure (no "0.0 pts"/"0%"), via the shared trend helper
- [x] **FIX-04**: Analytics overview labels use the app's terms (charges, balance, tenants)
- [x] **FIX-05**: An active lease's detail page offers Renew and Terminate
- [x] **FIX-06**: The printable Rental Application form claims no screening feature the product does not offer
- [x] **DATE-01**: Owner-facing figures bounded by "today" use the owner's local calendar day (sent by the browser), never the server's UTC day
- [x] **DATE-02**: A charge or receipt reversal is dated on the owner's local day
- [x] **DATE-03**: Server-side jobs keep a documented UTC day, and no owner RPC reads `current_date` for the owner's day *(Deposit and bank import functions read `current_date` only to refuse a date more than a day ahead, or a year ahead for an imported line; the owner supplies the date.)*
- [x] **UNIT-01**: Unit numbers and property names are stored trimmed by one shared SQL trim that matches `String.prototype.trim`; existing rows normalized
- [x] **UNIT-02**: The units uniqueness index and the lease lifecycle trigger use that shared trim
- [x] **EXP-01**: Owner can record an expense against a property (optionally a unit) without a maintenance request
- [x] **EXP-02**: Expenses carry a category from a landlord-cost set ready to map to Schedule E lines
- [x] **EXP-03**: Owner can make an expense recur (monthly/quarterly/yearly)
- [x] **EXP-04**: Owner can attach a receipt to an expense (document upload rail, storage-metered)
- [x] **EXP-05**: Maintenance-linked expenses keep working and are backfilled with property and category
- [x] **EXP-06**: Every expense reader (reports, analytics, property performance, tax/year-end) counts all expenses exactly once
- [x] **ROLL-01**: A monthly rent roll lists every unit's rent due, received, balance and days late from the ledger, with export
- [x] **ROLL-02**: Rent past its grace period raises an in-app and opt-out-able email alert, exactly once per charge
- [x] **ROLL-03**: Owner can generate and email a prefilled late-rent notice from the rent roll, saved to the vault
- [x] **ROLL-04**: Leases without a ledger are shown as untracked, never as $0 owed
- [x] **DEP-01**: Each lease records the deposit received (amount, date, where held), outside rent income
- [x] **DEP-02**: At move-out the owner itemizes deductions (linked to move-out inspection findings) and records the return
- [x] **DEP-03**: The app shows the property's state's return deadline on the lease and produces an itemized deduction letter PDF
- [x] **DEP-04**: Deposits held show as a liability and deductions/returns flow into reports correctly
- [x] **BANK-01**: Owner can upload and map a bank statement CSV and preview its rows
- [x] **BANK-02**: Imported deposits/debits are suggested as matches to ledger receipts/expenses and recorded only on confirmation
- [x] **BANK-03**: Re-importing overlapping statements never duplicates a transaction; each row traces to its file

#### Legal and consent (LEGAL)

- [x] **LEGAL-01**: Sign-up, by email and by Google, asks for agreement to the Terms and Privacy Policy and saves the accepted version and date
- [x] **LEGAL-02**: Pages with Meta's pixel show a notice with the opt-out; EU and UK visitors are asked before it loads
- [x] **LEGAL-03**: The privacy policy covers every cookie, applicant data and signing records, and the application and signing pages link to it
- [x] **LEGAL-04**: Account deletion removes the sign-in email, emergency contact and photo file, and kept records have an end date
- [x] **LEGAL-05**: The Terms name the legal entity and mailing address, and a refund policy page exists

### Follow-ups, campaign analytics and hardening (Phases 66.5.1, 66.8, 74 — inserted 2026-12-22)

Source: the pre-campaign fix list, the December checks and each phase's deferred items, gathered at the owner's request.

- [x] **LEFT-01**: Creating and editing a maintenance request follow the same database ownership rules
- [x] **LEFT-02**: The import dialogs drop the "CSV Requirements" block and keep the template download
- [x] **LEFT-03**: Completing a maintenance request asks for its actual cost and a note, and offers to record an expense (fix list UX-13)
- [x] **LEFT-04**: A bulk action raises one grouped notification (fix list UX-18)
- [x] **LEFT-05**: Phone numbers are stored in E.164 and formatted the same everywhere (fix list UX-10)
- [x] **LEFT-06**: The PDF preview's close button does not overlap the viewer's toolbar
- [x] **LEFT-07**: Dates shown from timestamps use the owner's local day
- [x] **LEFT-08**: The palette-navigation and "Getting Started" flash glitches deferred in 66.2 are re-checked, and fixed if present
- [x] **CAMP-01**: An admin leads view shows each sign-up's campaign, activation, status and revenue (fix list CA-1)
- [x] **CAMP-02**: A funnel and weekly cohorts by campaign, ad set and ad (fix list CA-2)
- [x] **CAMP-03**: Imported ad spend gives cost per sign-up, activated lead and paying customer (fix list CA-3)
- [x] **CAMP-04**: StartTrial and Subscribe reach Meta from the Stripe webhooks (fix list CA-4)
- [x] **CAMP-05**: The sign-up form records where a visitor stops: the step reached, the rule still missing and any error code, never what was typed (added 2026-12-25)
- [x] **CAMP-06**: A visit by a campaign link records how it left the page it opened: seconds spent, share of the page seen and the page opened next (added 2026-12-29)
- [x] **HARD-01**: Security-definer functions run with an empty `search_path`, or one that names `pg_temp` last
- [x] **HARD-02**: Owner guards compare with `IS DISTINCT FROM`
- [x] **HARD-03**: Trigger functions carry no EXECUTE grant for anon

## v2 Requirements (Deferred)

### AI Document Intelligence (AIDOC)

- **AIDOC-01**: Vault uploads auto-categorized — conflicts with the documented PROJECT.md Out of Scope entry ("Auto-categorization of documents — v2.6 deferred indefinitely"); revisiting requires explicit owner decision
- **AIDOC-02**: Key-term extraction from uploaded lease PDFs into lease records — same infrastructure family (local LLM/RAG exists for blog); defer until AIDOC-01 decision

### State notice library (NOTICE)

Moved out of v10.0 with Phase 68 (owner, 2026-12-29): the wording needs a lawyer's review, which waits for paying customers.

- **NOTICE-01**: Owner can generate state-aware notices (pay-or-quit, cure-or-quit, notice-of-entry, non-renewal) for a curated launch set of states on the lease-template rails
- **NOTICE-02**: Every generated notice carries counsel-reviewed "not legal advice — consult an attorney" disclaimer copy (ship-time legal review gate)
- **NOTICE-03**: Generated notices save to the document vault against the lease/tenant with a recordable service/delivery date
- **NOTICE-04**: Full 50-state notice coverage — launch is a curated subset; expansion is content/legal sourcing, not engineering

## Out of Scope

| Feature | Reason |
|---------|--------|
| Tenant portal / tenant or applicant accounts | Positioning invariant — tenants are records, never users |
| Rent payment facilitation (ACH, autopay, cards) | Demolished April 2026 by design; ledger is bookkeeping only |
| Tenant screening / background checks | Never built; FCRA liability sits with landlord; APPLY-06 disclaims |
| SMS notifications | No provider; toggle removed (HONEST-01), not built |
| Web Push / any service worker | SW permanently banned after stale-chunk prod incident; in-app center + email cover it |
| Auto-late-fee rules | Statutory-cap/dispute risk; competitors treat late fees as manual charge lines (LEDGER-05) |
| SSN collection on applications | Pure liability without screening; deliberate divergence from TurboTenant/Avail |
| Supabase Realtime for notifications | Polling suffices at this urgency level; keeps client model consistent |
| New npm runtime dependencies | Research-verified zero needed; every feature rides an existing rail |
| `cacheComponents` / `'use cache'` adoption | No payoff for the client-fetch data model; keep current Next.js 16 config |

## Traceability

Populated by roadmap creation (2026-07-19). Every v10 requirement maps to exactly one phase (52-65). No orphans, no double-mapping.

| Requirement | Phase | Status |
|-------------|-------|--------|
| NOTIF-01 | Phase 52 | Complete |
| NOTIF-02 | Phase 52 | Complete |
| NOTIF-03 | Phase 52 | Complete |
| NOTIF-04 | Phase 52 | Complete |
| NOTIF-05 | Phase 52 | Complete |
| ACT-01 | Phase 52 | Complete |
| ACT-02 | Phase 52 | Complete |
| HONEST-01 | Phase 52 | Complete |
| HONEST-02 | Phase 52 | Complete |
| CLEAN-01 | Phase 52 | Complete |
| CLEAN-02 | Phase 52 | Complete |
| REMIND-01 | Phase 53 | Complete |
| REMIND-02 | Phase 53 | Complete |
| REMIND-03 | Phase 53 | Complete |
| REMIND-04 | Phase 53 | Complete |
| REMIND-05 | Phase 53 | Complete |
| METER-01 | Phase 54 | Complete |
| METER-02 | Phase 54 | Complete |
| METER-03 | Phase 54 | Complete |
| METER-04 | Phase 54 | Complete |
| LEDGER-01 | Phase 55 | Complete |
| LEDGER-02 | Phase 55 | Complete |
| LEDGER-03 | Phase 55 | Complete |
| LEDGER-04 | Phase 55 | Complete |
| LEDGER-05 | Phase 55 | Complete |
| LEDGER-06 | Phase 55 | Complete |
| LEDGER-07 | Phase 55 | Complete |
| LEDGER-08 | Phase 55 | Complete |
| RPTHUB-01 | Phase 56 | Complete |
| RPTHUB-02 | Phase 56 | Complete |
| RPTHUB-03 | Phase 56 | Complete |
| RPTHUB-04 | Phase 56 | Complete |
| DOCS-01 | Phase 65 | Complete |
| APPLY-01 | Phase 66 | Complete |
| APPLY-02 | Phase 66 | Complete |
| APPLY-03 | Phase 66 | Complete |
| APPLY-04 | Phase 66 | Complete |
| APPLY-05 | Phase 66 | Complete |
| APPLY-06 | Phase 66 | Complete |
| RATE-01 | Phase 66.1 | Complete |
| RATE-02 | Phase 66.1 | Complete |
| RATE-03 | Phase 66.1 | Complete |
| RATE-04 | Phase 66.1 | Complete |
| UIC-01 | Phase 66.2 | Complete |
| UIC-02 | Phase 66.2 | Complete |
| UIC-03 | Phase 66.2 | Complete |
| UIC-04 | Phase 66.2 | Complete |
| UIC-05 | Phase 66.2 | Complete |
| UIC-06 | Phase 66.2 | Complete |
| UIC-07 | Phase 66.2 | Complete |
| UIC-08 | Phase 66.2 | Complete |
| COMMS-01 | Phase 67 | Complete |
| COMMS-02 | Phase 67 | Complete |
| COMMS-03 | Phase 67 | Complete |
| NOTICE-01 | Phase 68 | Deferred to v2 |
| NOTICE-02 | Phase 68 | Deferred to v2 |
| NOTICE-03 | Phase 68 | Deferred to v2 |
| COMPLY-01 | Phase 69 | Complete |
| COMPLY-02 | Phase 69 | Complete |
| TAX-01 | Phase 70 | Complete |
| TAX-02 | Phase 66.4 (EXP-04) | Complete |
| TAX-03 | Phase 70 | Complete |
| TAX-04 | Phase 70 | Complete |
| DIGEST-01 | Phase 71 | Complete |
| DIGEST-02 | Phase 71 | Complete |
| TURN-01 | Phase 72 | Complete |
| TURN-02 | Phase 72 | Complete |
| TURN-03 | Phase 72 | Complete |
| HONEST-03 | Phase 73 | Complete |
| HONEST-04 | Phase 73 | Complete |
| HONEST-05 | Phase 73 | Complete |

**Status audit (2026-12-28, updated 2026-12-29):** every requirement was checked against the live database, scheduled jobs, deployed functions, public pages and the code on `main`. v10.0 has 118 requirements: all 118 complete. METER-04 was listed as open because the storage limits were off; a CI test had been switching them off, which is fixed. HONEST-04 was reopened by the milestone audit and closed the same day: inspections are now in the sidebar, the command search and on the lease page. NOTICE-01 to NOTICE-03 left the milestone on 2026-12-29 with Phase 68 and are listed under v2. CAMP-06 was added and completed on 2026-12-29.

What each check cannot show: no signed-in walk of every screen was made, and some paths have no real use yet (no renewal reminder has been emailed to a real owner, no saved sign-up acceptance, no key date or turnover on a live account). The counts below are the original July scope.

**Coverage:**
- v10 requirements: 58 total (enumerated REQ-IDs across all 16 categories: REMIND 5, METER 4, HONEST 4, NOTIF 5, ACT 2, CLEAN 2, RPTHUB 4, DOCS 1, LEDGER 8, APPLY 6, COMMS 3, NOTICE 3, COMPLY 2, TAX 4, DIGEST 2, TURN 3)
- Mapped to phases: 58 ✓
- Unmapped: 0 ✓
- Double-mapped: 0 ✓

> **Count correction (2026-07-19):** the prior coverage note read "46 total." The actual enumerated REQ-IDs total **58**. All 58 are mapped across phases 52-65. The stale "46" figure is superseded.

> **Phase 56 split (2026-07-26, user scope correction):** DOCS-01 moved from Phase 56 to the new **Phase 65: Documents Landing**; Phase 56 now carries RPTHUB-01..04 only. Phase 65 takes the next free integer because project convention forbids decimals, and at the time it executed out of numeric sequence, immediately after Phase 56. That was resolved on 2026-08-04 by renumbering the then-unstarted phases 57-64 → 66-73, so numeric order now matches execution order; requirement mappings were carried across unchanged. RPTHUB-02's route count was corrected from "~15" to the actual 7 entries. Requirement count and mapping are unchanged at 58/58.

> **RPTHUB-01/02 amendment (2026-07-30, user scope correction — FULL SEPARATION):** The 2026-07-26 reading ("only `/analytics/financial` moves into the hub") was presented to the user as the recommended option and **rejected**. The locked position is full separation: the hub absorbs `/financials/*` only and holds **zero charts**; `/analytics/financial` **stays live and is not redirected**; `/reports/analytics` is **deleted** and 308s **into `/analytics/overview`**. The map is still 7 entries, but the 7th **inverts direction** and `/analytics/financial` moves from the source column into the do-not-redirect guard set. **This is a deliberate product decision, not a scope reduction to be quietly absorbed — do not re-merge the surfaces by following older text.** DOCS-01 → Phase 65 is unchanged. Requirement count and mapping are unchanged at 58/58.

---
*Requirements defined: 2026-07-19*
> **RPTHUB-01..04 marked Complete 2026-08-01, after production verification —
> not on plan completion.** All eight phase-56 plans deliberately left this file
> untouched: 56-01's reflexive `requirements.mark-complete` flipped RPTHUB-01/03
> to Complete while both were still false and had to be reverted, so every later
> plan was instructed not to mark. Evidence for each is in `56-VERIFICATION.md`
> (4/4 verified) plus live production probes against `ee6d48519`: all six hub
> redirects return 308 to their exact targets, `/reports/analytics` inverts to
> `/analytics/overview`, none of the ten guard paths leaked a 308,
> `/financials/nonexistent` 404s so the prefix is not over-matched, and all eight
> hub route files are present in the git tree at that SHA and in the CI build
> manifest. (Route existence is NOT evidenced by the 307-to-login probe: the
> proxy gates on the `/reports` prefix before routing, so a nonexistent path
> under it 307s identically.) RPTHUB-04's ordering was proven by CI rather than commit
> order: at `d2f00c4f8` the hub spec ran green while `/financials` was still in
> that build.

*Last updated: 2026-08-01 - RPTHUB-01..04 marked Complete after production verification (see the note above and 56-VERIFICATION.md). — RPTHUB-01/02 amended for full separation (hub is chart-free; `/analytics/financial` stays live; `/reports/analytics` → `/analytics/overview` inverts the 7th redirect). 58/58 still mapped across phases 52-65. (2026-07-26: Phase 56 split, DOCS-01 remapped to Phase 65, RPTHUB-02 route count corrected to 7. 2026-07-19: traceability populated by roadmap creation; corrected the stale "46 total" coverage count to the actual 58.)*
| FIX-01 | Phase 66.3 | Complete |
| FIX-02 | Phase 66.3 | Complete |
| FIX-03 | Phase 66.3 | Complete |
| FIX-04 | Phase 66.3 | Complete |
| FIX-05 | Phase 66.3 | Complete |
| FIX-06 | Phase 66.3 | Complete |
| DATE-01 | Phase 66.3.1 | Complete |
| DATE-02 | Phase 66.3.1 | Complete |
| DATE-03 | Phase 66.3.1 | Complete |
| UNIT-01 | Phase 66.3.1 | Complete |
| UNIT-02 | Phase 66.3.1 | Complete |
| EXP-01 | Phase 66.4 | Complete |
| EXP-02 | Phase 66.4 | Complete |
| EXP-03 | Phase 66.4 | Complete |
| EXP-04 | Phase 66.4 | Complete |
| EXP-05 | Phase 66.4 | Complete |
| EXP-06 | Phase 66.4 | Complete |
| ROLL-01 | Phase 66.5 | Complete |
| ROLL-02 | Phase 66.5 | Complete |
| ROLL-03 | Phase 66.5 | Complete |
| ROLL-04 | Phase 66.5 | Complete |
| DEP-01 | Phase 66.6 | Complete |
| DEP-02 | Phase 66.6 | Complete |
| DEP-03 | Phase 66.6 | Complete |
| DEP-04 | Phase 66.6 | Complete |
| BANK-01 | Phase 66.7 | Complete |
| BANK-02 | Phase 66.7 | Complete |
| BANK-03 | Phase 66.7 | Complete |
| LEFT-01 | Phase 66.5.1 | Complete |
| LEFT-02 | Phase 66.5.1 | Complete |
| LEFT-03 | Phase 66.5.1 | Complete |
| LEFT-04 | Phase 66.5.1 | Complete |
| LEFT-05 | Phase 66.5.1 | Complete |
| LEFT-06 | Phase 66.5.1 | Complete |
| LEFT-07 | Phase 66.5.1 | Complete |
| LEFT-08 | Phase 66.5.1 | Complete |
| CAMP-01 | Phase 66.8 | Complete |
| CAMP-02 | Phase 66.8 | Complete |
| CAMP-03 | Phase 66.8 | Complete |
| CAMP-04 | Phase 66.8 | Complete |
| CAMP-05 | Phase 66.8 | Complete |
| CAMP-06 | Phase 66.8 | Complete |
| LEGAL-01 | Phase 69.1 | Complete |
| LEGAL-02 | Phase 69.1 | Complete |
| LEGAL-03 | Phase 69.1 | Complete |
| LEGAL-04 | Phase 69.1 | Complete |
| LEGAL-05 | Phase 69.1 | Complete |
| HARD-01 | Phase 74 | Complete |
| HARD-02 | Phase 74 | Complete |
| HARD-03 | Phase 74 | Complete |
