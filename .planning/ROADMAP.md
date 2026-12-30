# Roadmap: TenantFlow

## Milestones

- ✅ **v1.0 Marketing Surface Honesty** — Phases 1-15 (shipped 2026-05-22)
- ✅ **v2.0 Dashboard Command Center** — Phases 1-7 (shipped 2026-06-02)
- ✅ **v3.0 Security Hardening** — Phases 1-3 (shipped 2026-06-02)
- ✅ **v4.0 Hardening & Hygiene** — Phases 1-8 (shipped 2026-06-07)
- ✅ **v5.0 AI Blog Content Engine** — Phases 9-14 (shipped 2026-06-10)
- ✅ **v6.0 Final Canonical Cleanup** — Phases 15-19 (shipped 2026-06-15)
- ⏸ **v7.0 TanStack Form Migration** — Phases 20-24 (paused: 20-22 merged)
- ✅ **v8.0 Correctness Restoration** — Phases 25-35 (shipped 2026-07-10)
- ✅ **v9.0 Full-Surface Remediation** — Phases 36-51 (shipped 2026-07-17)
- 🚧 **v10.0 Claims Integrity + Canonical Feature Expansion** — Phases 52-74 (active)

Archived roadmaps/requirements for v1.0–v9.0 live in `.planning/milestones/` (v9.0 at `milestones/v9.0-ROADMAP.md`).

## Overview

v10.0 closes the four verified claims-vs-code gaps from the 2026-07-19 feature audit (renewal reminders sold but undelivered, e-sign metering absent, storage quotas unenforced, dishonest SMS/push toggles), surfaces the built-but-orphaned backend (notification center, activity feed), consolidates the three duplicated financial-reporting surfaces into one hub, and ships the canonical landlord feature set (rent ledger, rental applications, tenant comms log, notice library, compliance tracking, Schedule E intelligence, owner digest, unit turnover) — every feature strictly within Next.js 16 idioms and the permanent positioning invariants (tenants are records not users, no rent-payment facilitation, no screening, no service worker). The build order is dependency-respecting: the notification write-path lands first (nearly every later feature calls `create_notification`), claims-integrity and the queue-drain-Resend delivery pattern come next, the rent ledger lands before any reporting/digest work so no metric gets re-fabricated, and the two highest-liability items (notice library, unit turnover) come last so every upstream primitive is already proven.

## Phases

**Phase Numbering:** Integer phases only (project convention — never decimals). Phase numbers continue across milestones; v9.0 ended at Phase 51, so v10.0 runs 52-65.

**Numbering (2026-07-26, revised 2026-08-04):** the Phase 56 split created **Phase 65: Documents Landing**, which took the next free integer because decimals are forbidden by project convention. That left 65 executing between 56 and the then-57, so numeric order and execution order disagreed.

On **2026-08-04**, after Phase 65 shipped, the eight still-unstarted phases were renumbered **57-64 → 66-73** so the two orders agree again. This was not cosmetic: GSD derives execution order from the phase-number integer and nothing else, so `phase.complete 65` had declared the whole milestone finished with eight phases outstanding, and every later phase would have pointed `next_phase` at the already-shipped 65. Renumbering removed the cause instead of hand-correcting each symptom.

None of the renumbered phases had a directory, plan, summary or PR, so nothing shipped was touched and Phase 65 keeps its number. Numeric order is now the execution order — there is no longer a special case to remember.

- [x] **Phase 52: Notification Center, Activity Feed & Channel Honesty** - Surface the orphaned `notifications`/`activity` backend as a bell + inbox + dashboard timeline; remove dishonest SMS/push toggles; drop orphan schema (completed 2026-07-19)
- [x] **Phase 53: Renewal Reminder Delivery** - Deliver the sold Growth/Max lease-renewal reminders in-house (edge fn draining `lease_reminders`), exactly-once, suppression-honoring, backlog dry-run gated (completed 2026-07-22)
- [x] **Phase 54: E-sign & Storage Metering** - Enforce the sold e-sign (25/mo Growth) and storage quotas with visible usage + upgrade prompts; grandfather existing over-quota owners (completed 2026-07-24)
- [x] **Phase 55: Rent Ledger** - Record-keeping ledger (expected charges, recorded receipts, running balance, late flags) that unlocks honest revenue analytics — no payment facilitation (completed 2026-07-25)
- [x] **Phase 56: Reporting Hub** - Collapse `/financials/*` into one chart-free `/reports` hub (statements + exports) with preserved tier-gating; **all** analytics including `/analytics/financial` stays its own peer section (completed 2026-07-31)
- [x] **Phase 65: Documents Landing** *(NEXT)* - Make `/documents` a real landing page (vault + lease template builder + printable templates) instead of a bare redirect *(executes immediately after Phase 56)* (completed 2026-08-03)
- [x] **Phase 66: Rental Application Intake** - Public `/apply/[token]` intake (no accounts, no SSN, no screening) with owner review queue + convert-to-tenant (completed 2026-08-15, #966)
- [x] **Phase 66.1: Postgres-backed rate limiting with trusted client-IP forwarding** *(INSERTED)* - Move the limiter off Upstash into Postgres, fail closed, with a real per-client key on `/apply/[token]` (completed 2026-08-22, #967)
- [x] **Phase 66.2: Tailwind v4 and shadcn/ui canonical remediation** *(INSERTED)* - Fix the live styling defects (magenta secondary, mobile control deformation, unreadable dark-mode surfaces) at the root, then canonicalize tokens, classes and vendored shadcn components, and move the owner shell to the canonical shadcn Sidebar. One PR.
- [x] **Phase 66.3: Lease and analytics fixes** *(INSERTED)* - Lease detail Terms/Timeline/Renew/Terminate, analytics trends and labels, printable application without screening claims (completed 2026-12-01, #1142; follow-ups #1153)
- [x] **Phase 66.3.1: Owner-local dates and unit whitespace** *(INSERTED)* - Owner date math uses the owner's local day instead of UTC; unit numbers and property names normalized on write (completed 2026-12-03, #1154)
- [x] **Phase 66.4: Record any expense** *(INSERTED)* - Property-level expenses with categories, recurring entries and receipts
- [x] **Phase 66.5: Rent roll and late-rent alerts** *(INSERTED)* (completed 2026-12-20; #1171, #1172)
- [x] **Phase 66.5.1: Campaign follow-ups** *(INSERTED)* - The small fixes left over from the pre-campaign fix list and the late-December checks (completed 2026-12-22; #1204 to #1213)
- [x] **Phase 66.6: Security deposit tracking** *(INSERTED)*
- [x] **Phase 66.7: Bank statement CSV import** *(INSERTED)*
- [x] **Phase 66.8: Campaign analytics** *(INSERTED)* - Leads view, sign-up funnel, ad spend against results, paid conversions to Meta
- [x] **Phase 67: Tenant Communication Log** - Owner-side comms timeline: logged notes/calls + auto-logged suppression-honoring email from the app
- [x] **Phase 70: Schedule E Expense Intelligence** *(moved ahead of 68 by the owner, 2026-12-26)* - Each expense on its Schedule E line, receipts attached, an annual report as CSV or PDF (completed 2026-12-26)
- **Phase 68: State-Aware Notice Library** *(SHELVED by the owner, 2026-12-29)* - Out of v10.0: the wording needs a lawyer's review, which waits for paying customers. NOTICE-01 to NOTICE-04 are in REQUIREMENTS.md under v2
- [x] **Phase 69: Compliance & Key-Date Tracking** - Track per-property key dates (insurance/license/tax/inspection) with reminders through the shared reminder rail
- [x] **Phase 69.1: Legal and consent** *(INSERTED, done 2026-12-28; one follow-up open)* - Terms accepted at sign-up, an ad tracking notice and EU/UK consent, a complete privacy policy, a real end date for deleted accounts, refund terms and the legal entity
- [x] **Phase 71: Scheduled Owner Digest** - Monthly ledger-backed email digest (occupancy, collected vs scheduled, expiring leases, open maintenance), exactly-once, opt-out honored
- [x] **Phase 72: Unit Turnover Workflow** - Chain move-out inspection → auto-drafted maintenance → deposit worksheet → unit-ready, orchestrating existing subsystems
- [x] **Phase 73: Claims Alignment & Marketing Truth** - Confirm-or-soften support claims (owner decision) and sweep marketing/pricing to truthfully reflect every shipped v10.0 capability
- [x] **Phase 74: Database hardening** - Empty search_path on definer functions, null-safe owner guards, trigger-function grants

## Phase Details

### Phase 52: Notification Center, Activity Feed & Channel Honesty
**Goal**: The orphaned `notifications`/`activity` backend becomes user-facing (bell + inbox + dashboard timeline), the shared `create_notification` write-path exists for every later feature to call, dishonest notification channels are removed, and residual demolished-feature schema is cleaned.
**Depends on**: Nothing (first phase — establishes the notification write-path primitive)
**Requirements**: NOTIF-01, NOTIF-02, NOTIF-03, NOTIF-04, NOTIF-05, ACT-01, ACT-02, HONEST-01, HONEST-02, CLEAN-01, CLEAN-02
**Success Criteria** (what must be TRUE):
  1. Owner sees a notification bell with a live unread count in the app-shell header and can open an inbox to mark items read/unread including mark-all-read (TanStack Query 60s poll, no Realtime)
  2. Product events (lease signed, renewal reminder sent, application received, maintenance created, digest sent) generate notifications via a `create_notification` RPC on the owner-scoped `notifications` table
  3. Owner sees a historical activity timeline on the dashboard sourced from `get_user_dashboard_activities`, visually disambiguated from the notification center (feed = historical, center = actionable read/unread)
  4. Settings no longer renders the SMS toggle or the browser-push toggle (no delivery infrastructure exists; in-app + email cover the need)
  5. Notifications are bounded by an archive-then-delete retention cron (3 AM window); the orphaned `payout_events` table and dead `docuseal_document_url` column are dropped
**Plans**: 8 plans
- [x] 52-01-PLAN.md — Notification write-path RPC + owner RLS reconcile (NOTIF-01)
- [x] 52-02-PLAN.md — Notification + activity event triggers + finalize-failed edge fn (NOTIF-04, ACT-01 write-path)
- [x] 52-03-PLAN.md — Retention cron + orphan schema reconcile (NOTIF-05, CLEAN-01/02)
- [x] 52-04-PLAN.md — Notification data layer: keys + mark-read mutations (NOTIF-02/03)
- [x] 52-05-PLAN.md — Notification bell + popover header island (NOTIF-02/03)
- [x] 52-06-PLAN.md — /notifications inbox page + E2E smoke (NOTIF-03)
- [x] 52-07-PLAN.md — Dashboard activity card (ACT-01/02)
- [x] 52-08-PLAN.md — Settings channel honesty (HONEST-01/02)
**UI hint**: yes

### Phase 53: Renewal Reminder Delivery
**Goal**: The renewal-reminder feature sold on Growth/Max is actually delivered in-house, exactly once, honoring every suppression layer, without storming a stale backlog at go-live.
**Depends on**: Phase 52 (writes an in-app notification per delivered reminder)
**Requirements**: REMIND-01, REMIND-02, REMIND-03, REMIND-04, REMIND-05
**Success Criteria** (what must be TRUE):
  1. A Growth/Max owner with an expiring lease receives an automated renewal-reminder email delivered by a `send-lease-reminders` Edge Function draining `lease_reminders` on pg_cron (dead n8n `wf-lease-reminder` hop removed)
  2. Each reminder is delivered exactly once per (lease, reminder_type) via a delivery-state column + `FOR UPDATE SKIP LOCKED` drain + Resend Idempotency-Key
  3. Reminder delivery honors all suppression layers — `notification_settings` opt-out, `email_suppressions`, and the re-ported synthetic-CI-owner guard
  4. Each delivered reminder also creates an in-app notification via the Phase 52 write-path
  5. Delivery is only enabled after a backlog dry-run counts and expires/clears queued `lease_reminders` (no reminder storm)
**Plans**: 4 plans
- [x] 53-01-PLAN.md — Migration A: delivery-state columns + notification_type CHECK extension + reminders_delivery_enabled flag (default OFF) + claim_lease_reminders RPC
- [x] 53-02-PLAN.md — send-lease-reminders drainer (bearer auth, flag gate, ordered suppression, new reminder email template, create_notification) + Deno branch-matrix test + config.toml/TYPE_VISUALS wiring
- [x] 53-03-PLAN.md — Deploy the drainer + Migration B drain cron (invoke_send_lease_reminders + cron.schedule) + invoke-secret wiring (still flag-OFF no-op)
- [x] 53-04-PLAN.md — Migration C go-flip (count → expire backlog without sending → drop n8n trigger/fn → flip flag LAST) + RLS integration test, behind a blocking go-live checkpoint
**Waves**: strictly sequential — Wave 1 (53-01) → Wave 2 (53-02) → Wave 3 (53-03 deploy) → Wave 4 (53-04 flip). Migration C physically cannot precede the deploy (encoded via depends_on).
**Gate**: REMIND-04 pre-flip backlog dry-run — delivery must not be enabled until the queued backlog is counted and cleared (Migration C, Plan 04, gated by a blocking human-verify checkpoint).

### Phase 54: E-sign & Storage Metering
**Goal**: The sold e-sign monthly cap and storage quotas are actually enforced with visible usage and upgrade prompts, while existing over-quota owners are grandfathered so nobody is retroactively locked out.
**Depends on**: Phase 52 (shares Settings surface / upgrade-prompt pattern; no hard dependency on 53)
**Requirements**: METER-01, METER-02, METER-03, METER-04
**Success Criteria** (what must be TRUE):
  1. Growth e-sign sends are metered at 25/month enforced race-safely (append-only `esign_events` + atomic count-and-insert RPC at the `lease-signature` send path after `checkTierEntitlement`); Max is unlimited
  2. Owner sees current-month e-sign usage in Settings and gets an upgrade prompt at/near the cap
  3. Owner sees storage usage vs plan quota in Settings, computed by an RPC summing `storage.objects.metadata->>'size'` across the owner's objects
  4. Uploads are soft-enforced against the plan quota with an upgrade prompt; a pre-launch over-quota population report gates enforcement and existing over-quota owners are grandfathered (never blocked from reads/downloads/deletes)
**Plans**: 7 plans
- [x] 54-01-PLAN.md — E-sign metering DB layer: append-only `esign_events` + advisory-lock `meter_esign_send` RPC + `get_esign_usage_current_month` read RPC (METER-01)
- [x] 54-02-PLAN.md — E-sign edge-fn hook: `meter_esign_send` at the `lease-signature` send path (send-only, D-02) + 402 over-cap upgrade CTA wiring (METER-01)
- [x] 54-03-PLAN.md — Storage quota + usage DB layer: net-new `get_owner_storage_limit_gb` (Max -1) + path `storage_object_owner` resolver + `get_owner_storage_usage` SUM + `get_storage_usage_summary` read RPC (METER-03)
- [x] 54-04-PLAN.md — Storage upload guard: BEFORE INSERT trigger on `storage.objects` + `users.storage_grandfathered_at` + `storage_enforcement_enabled` flag seeded OFF (METER-04)
- [x] 54-05-PLAN.md — Settings usage widgets: e-sign + storage usage bars with 80% near-cap upgrade prompts + `formatBytes` GB fix (METER-02, METER-03)
- [x] 54-07-PLAN.md — Storage upload-CTA client wiring: `plan_limit_exceeded:` StorageApiError detector + proactive `usageQueries.storage` pre-check → Upgrade toast, wired into the 3 real upload sites (documents, images, avatar) (METER-04)
- [x] 54-06-PLAN.md — Grandfather snapshot go-flip gate: over-quota report → stamp grandfather → flip flag LAST, behind a blocking human-verify checkpoint (METER-04)
**Waves**: Wave 1 (54-01) → Wave 2 (54-02 edge hook, 54-03 storage DB — parallel) → Wave 3 (54-04 guard, 54-05 Settings UI — parallel) → Wave 4 (54-07 upload-CTA client wiring) → Wave 5 (54-06 go-flip gate). Migrations apply sequentially (shared `src/types/supabase.ts` regen); the go-flip ships LAST — after the client Upgrade-prompt path (54-07) — behind a blocking checkpoint, so enforcement never goes live without the upgrade prompt.
**Gate**: METER-04 pre-flip grandfather report — the over-quota owner population must be reported and grandfathered before upload enforcement flips on.
**UI hint**: yes

### Phase 55: Rent Ledger
**Goal**: Owner has a record-keeping rent ledger — expected charges from lease terms, recorded receipts, per-lease running balance, late flags — that becomes the single source of truth for honest "collected" revenue, with zero payment facilitation and zero money-boundary regressions.
**Depends on**: Phase 52 (notifications); sequenced before Phases 56 & 62 so no reporting/digest metric is re-fabricated
**Requirements**: LEDGER-01, LEDGER-02, LEDGER-03, LEDGER-04, LEDGER-05, LEDGER-06, LEDGER-07, LEDGER-08
**Success Criteria** (what must be TRUE):
  1. Monthly rent charges auto-generate from active lease terms into `rent_charges` via pg_cron in `numeric(10,2)` dollars, converting the integer `leases.rent_amount` boundary exactly once (no 100× regressions, `UNIQUE(lease_id, period_start)` idempotency)
  2. Owner can record payments received into `rent_receipts` (date, amount, method label — no payment rails) including partial payments as discrete entries, and add manual charge/credit lines
  3. Owner sees per-lease running balance (Σ charges − Σ receipts/credits) with unpaid past-due charges flagged late; ledger onboarding uses a "track since" date + opening balance (no history backfill)
  4. Ledger entries are append-only — corrections are reversal entries, never edits or deletes
  5. Revenue analytics adopt one revenue definition (lease-derived = scheduled, ledger = collected, no double-counting) and the collection-rate KPI returns to the dashboard from ledger actuals
**Plans**: 8 plans
- [x] 55-01-PLAN.md — Ledger schema (rent_charges/rent_receipts append-only + RLS + guard trigger + ledger_start_date) + charge-generation cron
- [x] 55-02-PLAN.md — Ledger read/reverse/onboarding RPCs + revenue-collected integration (fill collections, get_collection_rate)
- [x] 55-03-PLAN.md — Ledger-math derivation module (TDD) + Wave 0 tests (balance/money-guard unit + isolation/append-only/generation RLS scaffolds)
- [x] 55-04-PLAN.md — [BLOCKING] Apply migrations via MCP + reconcile timestamps + db:types + run integration suite (owner-run gate)
- [x] 55-05-PLAN.md — Ledger data layer: query-key factories + typed mappers + record/add-line/track/reverse mutations + hooks
- [x] 55-06-PLAN.md — Ledger action dialogs: record-receipt (per-charge partials) + add-line (manual charge/credit) + track-since onboarding
- [x] 55-07-PLAN.md — Per-lease Ledger tab (balance strip + append-only table + badges + reverse) + mount in lease detail Tabs
- [x] 55-08-PLAN.md — Collection-rate KPI from ledger actuals + Scheduled/Collected revenue relabel
**Waves**: Wave 1 (55-01, 55-02, 55-03 — parallel) -> Wave 2 (55-04 [BLOCKING] apply+types) -> Wave 3 (55-05, 55-08 — parallel) -> Wave 4 (55-06 dialogs) -> Wave 5 (55-07 ledger tab). Migrations apply as one unit in 55-04 (shared src/types/supabase.ts regen); frontend builds only against the regenerated live types.
**UI hint**: yes

### Phase 56: Reporting Hub
**Goal**: The duplicated financial-statement surfaces (`/financials/*` and the chart-bearing `/reports/*` index) collapse into one `/reports` hub holding statements + exports and **zero charts**, with tier-gating provably intact, while **all** analytics — operational and financial — stays a separate, untouched peer section.
**Depends on**: Phase 55 (hub launches with real ledger actuals, not a re-fabricated `collection_rate`)
**Requirements**: RPTHUB-01, RPTHUB-02, RPTHUB-03, RPTHUB-04
**Success Criteria** (what must be TRUE):
  1. One unified `/reports` hub is the single navigation entry for reporting — **financial statements + exports only, with ZERO charts anywhere under `/reports/**`** — absorbing all six `/financials/*` routes. No `recharts` / `ChartContainer` / `ResponsiveContainer` survives under `src/app/(owner)/reports/**`
  2. `/analytics` remains its own peer navigation section with **all seven** pages untouched — the index plus `financial`, `leases`, `maintenance`, `occupancy`, `overview`, `property-performance` keep their URLs and none is absorbed. **`/analytics/financial` stays live and is NOT redirected.** (Reports = "what do I owe / what did I collect"; Analytics = "how is the portfolio trending")
  3. All seven redirect entries resolve as 308s via `next.config.ts` `redirects()` — **six INTO the hub** (the `/financials/*` routes) and **one OUT of it** (`/reports/analytics` → `/analytics/overview`, targeting the concrete route because `/analytics` itself in-page-redirects there). No 404s, no `proxy.ts` involvement; routes that are not moving emit no redirect — 3 identity no-ops (`/reports`, `/reports/generate`, `/reports/year-end`) and all 7 `/analytics/*` pages
  4. Premium report export tier-gating (`export-report` `PREMIUM_REPORT_TYPES`) is verified intact after consolidation, and E2E covers hub routes before legacy routes are removed
**Plans**: 8 plans in 6 waves

Plans:
- [x] 56-01-PLAN.md — Hub building blocks: 7-entry directory, uniform tile, D-30 summary strip, premium-slug mirror
- [x] 56-02-PLAN.md — The 7-entry redirect map module plus its 17 pinned invariants
- [x] 56-03-PLAN.md — Hub index RSC rewrite, /reports/analytics deletion, zero-charts guard
- [x] 56-04-PLAN.md — Tier-gate drift guard across both edge functions and the frontend mirror
- [x] 56-05-PLAN.md — Five statement routes copied into the hub (copy, not move — RPTHUB-04 ordering)
- [x] 56-06-PLAN.md — E2E hub-route gate in owner-axe (RPTHUB-04 — must be green before wave 5)
  - **GREEN IN CI.** Supersedes the "never executed" note that stood here while the gate was pending.
    CI executed it at `d2f00c4f8`: `e2e-smoke` reported 88 passed + 1 skipped = 89, matching a local
    `--list` under CI's exact three-project invocation — and `src/app/(owner)/financials` was still
    present in that build, so the replacement was proven BEFORE the deletion, which is RPTHUB-04
    itself. At HEAD the same selection lists 106 (89 + 17 redirect assertions) and CI ran 105 + 1
    skipped. Still not runnable locally: `playwright.config.ts` deletes `.env.local` and the
    `E2E_OWNER_*` secrets are CI-only. See `56-06-SUMMARY.md` and `56-VERIFICATION.md`.
- [x] 56-07-PLAN.md — Legacy /financials deletion, next.config.ts wiring, 17 live redirect assertions
- [x] 56-08-PLAN.md — Nav/palette/breadcrumb repointing plus the D-35 and D-37 claims excisions (wave 6 — depends on 56-07; it owns the global /financials sweep, which spans both plans' file sets)
**UI hint**: yes
**Revision (2026-07-26 — user scope correction, supersedes the pre-split phase definition):** Phase 56 was previously "Reporting Hub & Documents Landing" and previously absorbed all of `/analytics/*`. Two corrections: (a) the analytics absorption was cut back — analytics stays a separate section for navigational clarity; (b) DOCS-01 and the entire `/documents` landing moved out to **Phase 65**. The two shipped surfaces share no code, no routes and no tests.
**Revision (2026-07-30 — FULL SEPARATION, supersedes the 2026-07-26 partial separation):** The 2026-07-26 position — "only `/analytics/financial` moves into the hub" — was put to the user again as the RECOMMENDED option and **rejected** in favour of full separation. **NO analytics moves into the hub.** `/reports` holds financial statements + exports with **zero charts**; `/analytics/financial` **stays live at its current route and is not redirected**; `/reports/analytics` is **deleted** and 308s **into `/analytics/overview`** — the one redirect in this phase pointing away from the hub. Reports and Analytics are two peer top-level nav entries. The map is still 7 entries, but the 7th **inverts direction**, and `/analytics/financial` moves from the source column to the do-not-redirect guard set. Additionally, the permanently-zero `get_billing_insights`-backed analytics cards (`analytics-stats-row.tsx`, `analytics-payment-methods-chart.tsx`) are **deleted** rather than relocated — a verified live production defect (snake_case parse vs camelCase RPC payload, zero key overlap) compounded by the data being TenantFlow subscription billing, not rental revenue. **The Phase 65 split is unchanged.**

### Phase 65: Documents Landing
**Goal**: `/documents` stops being a bare redirect and becomes a real landing page — a navigation surface with entry points to the document vault, the lease template builder, and the printable templates.
**Depends on**: Nothing. Sequenced immediately after Phase 56 for release order only — it shares no code, no routes and no tests with the reporting hub.
**Requirements**: DOCS-01
**Success Criteria** (what must be TRUE):
  1. `/documents` renders a real landing page with entry points to the vault, the lease template builder and the printable templates — the existing `permanentRedirect('/documents/vault')` is deliberately reversed, and the reversal is recorded in-code as superseding the earlier decision
  2. `/documents/vault` stays the canonical vault URL — the landing links to it; no sidebar, marketing or deep-link target outside this phase changes
  3. The landing's recent-documents panel reuses the vault's existing query/mapper rather than a second data source, so the two surfaces can never disagree
**Plans**: 3 plans in 2 waves
Plans:
- [x] 65-01-PLAN.md — Reverse the redirect; hub entries module + tile + RSC landing shell (wave 1)
- [x] 65-02-PLAN.md — Recent-documents client island wired into Band 1, plus the D-11 search-key invalidation that makes "Recently" true (wave 2 — depends on 65-01; both touch page.tsx)
- [x] 65-03-PLAN.md — Sidebar flat Documents entry + Templates section deletion, Cmd+K repoint, breadcrumb labels (wave 1, parallel with 65-01)
**UI hint**: yes
**Numbering note:** created 2026-07-26 by splitting Phase 56, taking the next free integer because decimals are forbidden by project convention. It executed directly after 56. The unstarted phases that followed were renumbered 57-64 → 66-73 on 2026-08-04, so this phase's number is no longer out of order — see the numbering section at the top.

### Phase 66: Rental Application Intake
**Goal**: Owner can collect standardized rental applications via a public hashed-token link — no applicant accounts, no SSN, no screening — and convert approved applicants into tenant records, with a real PII retention path.
**Depends on**: Phase 52 (owner notification on submission); independent of ledger/reporting
**Requirements**: APPLY-01, APPLY-02, APPLY-03, APPLY-04, APPLY-05, APPLY-06
**Success Criteria** (what must be TRUE):
  1. Owner generates a shareable application link for a vacant unit — 256-bit token stored SHA-256-hashed, public `/apply/[token]` page (mirrors `/sign/[token]`)
  2. An applicant submits without an account via a `verify_jwt=false` Edge-Function-mediated insert (never an anonymous RLS INSERT) with per-IP rate limit + honeypot; SSN is never collected
  3. Owner reviews applications per unit through a new / reviewing / approved / rejected workflow, and approving converts the applicant into a tenant record with prefilled fields
  4. Applicant PII auto-purges for non-converted applications after a defined window (cron) and cascades on owner GDPR deletion
  5. The application surface explicitly discloses that screening/FCRA duties sit with the landlord and TenantFlow performs no screening

**Requirement-text correction (D-13):** SC-1 previously said the route is "added to proxy `PUBLIC_ROUTES`". `PUBLIC_ROUTES` does not exist in this codebase — `grep -rn "PUBLIC_ROUTES" src/` returns nothing. The proxy gates on `PRIVATE_ROUTE_PREFIXES`, a deny-list, so `/apply/[token]` is public by NOT being added to it. The phrase is struck rather than implemented; `/applications` (the owner queue) IS added to the deny-list.

**Plans**: 17 plans
Plans:
- [x] 66-01-PLAN.md — Migration A: tables, CHECK constraints, indexes, RLS, anon revokes, notification_type extension (APPLY-01/02/03/05)
- [x] 66-02-PLAN.md — Shared contracts: strict zod schema, Deno bot guards + payload validator, locked copy constants (APPLY-02/03/06)
- [x] 66-03-PLAN.md — Route gating, robots drift guard, nav + breadcrumb + notification visual (APPLY-01/03)
- [x] 66-04-PLAN.md — Migration B: the seven RPCs, fail-closed caps under FOR UPDATE, grant lockdown (APPLY-01/02/03/04)
- [x] 66-05-PLAN.md — Migration C/D: 730-day anonymize sweep + cron + GDPR cascade (APPLY-05)
- [x] 66-06-PLAN.md — **[BLOCKING, owner-gated]** apply migrations via MCP, reconcile filenames, `db:types`, production smokes
- [x] 66-07-PLAN.md — `apply-token` Edge Function (verify_jwt=false) + config.toml + contract guard (APPLY-02)
- [x] 66-08-PLAN.md — **[owner-gated]** deploy `apply-token` + boundary verification (APPLY-02)
- [x] 66-09-PLAN.md — Owner data layer: queryOptions factories, typed mappers, mutation options (APPLY-01/03/04)
- [x] 66-10-PLAN.md — RLS integration suites: anon denial, owner isolation, caps under concurrency, retention (APPLY-01..05)
- [x] 66-11-PLAN.md — Public `/apply/[token]` RSC page + apply-context (APPLY-01/06)
- [x] 66-12-PLAN.md — The applicant form: 5 sections, honeypot, disclaimer, attestation, six states (APPLY-02/06)
- [x] 66-13-PLAN.md — `/applications` queue page, filters, pagination, status badge (APPLY-03)
- [x] 66-14-PLAN.md — Application-links band: create, copy, revoke (APPLY-01)
- [x] 66-15-PLAN.md — `/applications/[id]` detail, decline dialog, delete, anonymized treatment (APPLY-03/04)
- [x] 66-16-PLAN.md — Convert to tenant: prefill at BOTH call sites + conversion recording (APPLY-04)
- [x] 66-17-PLAN.md — E2E: 16 public + 5 owner geometry/order assertions (APPLY-01/02/03/04/06)
**Waves**: 1 → {01, 02, 03} · 2 → {04, 05} · 3 → {06, 07} · 4 → {08, 09, 11} · 5 → {10, 12, 13, 16} · 6 → {14, 15} · 7 → {17}
**Gate**: 66-06 is a blocking owner-gated production migration (`autonomous: false`); 66-08 is a blocking owner-run Edge Function deploy. No wave-4 plan may start before 66-06 is green — build and typecheck both pass against a stale generated `supabase.ts`, so a green CI is not evidence the schema exists.
**UI hint**: yes

### Phase 66.1: Postgres-backed rate limiting with trusted client-IP forwarding (INSERTED)

**Goal**: Every rate limit in the product actually enforces something. Move the limiter off Upstash into the Supabase Postgres this project already pays for — putting it in the SAME failure domain as the write it guards, so it fails CLOSED instead of open — and give it a real per-client key on `/apply/[token]` by having the RSC forward the true client address under a shared-secret Bearer.

**Depends on**: Phase 66 (merged — the surface being protected)
**Requirements**: RATE-01, RATE-02, RATE-03, RATE-04

**Why this is inserted rather than queued**: the limiter has been a no-op product-wide for months and nobody noticed. Upstash's free-tier database was reaped for inactivity, and the tier permits only one database per account — one already serves another purpose — so the dependency cannot simply be restored. The failure was silent because the limiter lives in a different failure domain from the thing it protects, which is also why it was written to fail open.

**Success Criteria** (what must be TRUE):
  1. `_shared/rate-limit.ts` calls a Postgres `check_rate_limit` RPC instead of Upstash, keeping its exported signature so all five deployed edge functions inherit the change with no call-site edits
  2. The limiter fails CLOSED — if the database is unreachable the guarded write fails anyway, so there is no fail-open branch left to hide an outage
  3. `/apply/[token]` gets a genuine per-client rate-limit key: the RSC forwards the real client address, authenticated by a constant-time shared-secret Bearer (the pattern `send-lease-reminders` already uses), and `getClientIp` trusts a forwarded address ONLY when that secret validates
  4. The forwarding path is non-regressive by construction: absent/invalid secret, or missing header, falls back to the connection address — today's exact behaviour — so the change can never be worse than the status quo
  5. A limiter outage is OBSERVABLE: the existing structured `rate_limit_error` event reaches Sentry, so the next failure is noticed rather than discovered by review months later
  6. Deferred item D5 is closed, and `deferred-items.md` records how

**Scope notes**:
- New `public.rate_limit_counters` table + SECURITY DEFINER `check_rate_limit(text, int, int)` with `search_path = public`, service_role only. One atomic `INSERT … ON CONFLICT DO UPDATE` — no read-then-write race, matching the discipline `submit_rental_application` already uses.
- pg_cron cleanup at **3:25 UTC** (verified free; 3:35 is the Phase 66 retention sweep).
- The 800ms Upstash timeout hack in `_shared/rate-limit.ts` goes away — a same-region round trip is ~10-30ms, not 4.4s.
- Redeploys: `apply-token`, `sign-lease-token`, `lease-signature`, `newsletter-subscribe`, `send-contact-email`.
- **New trust boundary**: if the forwarding secret leaks, an attacker can spoof their rate-limit identity. Handled exactly like `REMINDERS_INVOKE_SECRET` — a Supabase function secret plus a Vercel env var, never in the repo. This must be stated in the phase's threat model, not discovered in review.

Plans:
- [x] 66.1-01-PLAN.md — `rate_limit_counters` + two-guard `check_rate_limit` + pg_cron cleanup at 3:25 UTC; 64-client concurrency test (RATE-01, RATE-02)
- [x] 66.1-02-PLAN.md — OWNER-GATED: apply to production via the Management API, verify behaviourally, reconcile the filename (RATE-01, RATE-02)
- [x] 66.1-03-PLAN.md — Rewrite `_shared/rate-limit.ts` fail-closed; bind Sentry in `_shared/errors.ts` (RATE-01, RATE-02, RATE-04)
- [x] 66.1-04-PLAN.md — Trusted client-IP forwarding, RSC and `getClientIp` in one plan (RATE-03)
- [x] 66.1-05-PLAN.md — OWNER-GATED: secrets, five redeploys, and every proof that needs a deployment (RATE-02, RATE-03, RATE-04)

### Phase 66.2: Tailwind v4 and shadcn/ui canonical remediation (INSERTED)

**Goal**: Fix every Tailwind v4 / shadcn/ui defect found by the 2026-10-25 audit at its root, and prove each fix by measurement. Leave the styling layer canonical:
- the token layer uses the shadcn `:root`/`.dark` + `@theme inline` structure;
- Tailwind scans only `src/`;
- first-party classes are canonical by Tailwind's own canonicalizer;
- vendored shadcn components track the new-york-v4 registry, with intentional customizations preserved;
- the owner dashboard sidebar is the canonical shadcn Sidebar.

**Depends on**: Phase 66.1 (merged as #967 on 2026-08-22, so the sequential discipline holds). No shared surface with 67-73.
**Requirements**: UIC-01, UIC-02, UIC-03, UIC-04, UIC-05, UIC-06, UIC-07, UIC-08

**Why this is inserted rather than queued**: two defects are live in production for every visitor.
- Light-mode `--color-secondary` has chroma 3.51 (a dropped "0.0"), so every secondary Button/Badge renders rgb(255, 0, 255). The `/help` "Start free — no card" CTA is magenta today, and light is the default theme.
- Below 768px, an unlayered global rule outranks every utility and turns the `/pricing` and `/signup` switches into 44×44 grey discs.

Dark mode is unreadable in places too: the Renew Lease dialog measures 1.01:1 contrast.

**Source package**: `.planning/tailwind-shadcn/`
- `PLAN.md`: findings B1-B11 / X1-X6, metrics M1-M10 / R1-R5, decisions log, guards G1-G8, verification protocol.
- `audit/audit.mjs` and `audit/render-check.mjs`: re-measure every metric.
- `research/shadcn-component-audit.md` and `research/sidebar-migration-design.md`: raw subagent reports, **unverified**.

**Success Criteria** (what must be TRUE):
  1. Rendered metrics R1-R5 are at target.
     - Light `bg-secondary` renders the intended pale blue.
     - `.font-mono` and `<code>` resolve Geist Mono; `<html>` and the global-error page resolve Roboto.
     - Every render-check surface meets WCAG AA in both themes: text ≥ 4.5:1, icons ≥ 3:1.
     - At 390px the Switch renders 32×18.4 and buttons keep their own padding, while 44px touch-target minimums hold.
  2. `cn()` keeps every custom theme key. A custom font size is never dropped next to a text color, custom leading/duration/spacing keys merge, and a guard derives the key list from `globals.css`.
  3. Guards G1-G8 run in the unit project against the compiled CSS, and the two tautological token tests are gone.
  4. Audit metrics M1-M10 are at target:
     - ~914 files scanned (`src/` only);
     - zero dead theme vars, custom properties, `@utility` rules, keyframes or class selectors;
     - `dashboard.css` folded into `globals.css` and deleted;
     - zero `@utility` collisions, zero invalid `oklch()`, zero non-inline theme vars that reference other vars;
     - zero non-canonical first-party classes.
  5. The token restructure is value-neutral: the render-check snapshot of every `--color-*` token, in light and dark, is identical before and after. The screenshot matrix is unchanged apart from the intended fixes.
  6. Every vendored shadcn component is either in sync with new-york-v4 or carries a documented intentional divergence. Every component-audit defect that research confirms is fixed (e.g. 2FA OTP slots, chart gridlines, Cmd+K selectors, Progress `aria-valuenow`).
  7. The owner shell uses the canonical shadcn Sidebar, with brand `--sidebar-*` tokens and an `lg` breakpoint. It preserves 56 D-07, 56 D-24 and 65 D-08-D-10, exactly one `<main id="main-content">`, label-in-name, and zero axe AA violations in `owner-axe`.
  8. It ships as ONE PR from `gsd/phase-66.2-tailwind-v4-and-shadcn-ui-canonical-remediation` through the perfect-PR gate.

**Constraints carried in** (import conflict report, approved 2026-10-25):
- The decimal number is deliberate. An integer 74 would sort after 73, so `phase.complete 74` would stamp v10.0 complete with 67-73 outstanding. Same precedent as 66.1.
- Locked nav decisions 56 D-07, 56 D-24 and 65 D-08/D-09/D-10 must survive the sidebar migration.
- No hex literal anywhere in the diff (PROJECT.md Constraints). The chart gridline fix must not restore `[stroke='#ccc']` / `[stroke='#fff']` selectors.
- Research reproduces or refutes every claim in both raw reports before the planner relies on it.
- Zero new npm runtime dependencies. The registry's `cn` package is not adopted; imports stay on `#lib/utils`.

**Plans:** 39 plans

Plans:
- [x] 66.2-01-PLAN.md — Measurement tooling
- [x] 66.2-02-PLAN.md — Baseline Capture
- [x] 66.2-03-PLAN.md — Guard Scaffolding
- [x] 66.2-04-PLAN.md — Light Secondary Fix + Guards G1/G6
- [x] 66.2-05-PLAN.md — Fonts on html, inline font stacks and guard G2
- [x] 66.2-06-PLAN.md — B2 touch-target relayer (D-08)
- [x] 66.2-07-PLAN.md — B4 light-only tokens, B5 dark prose, B6 BorderBeam colors, guard G4
- [x] 66.2-08-PLAN.md — B8 text-caption / text-muted shadowing removal and guard G3
- [x] 66.2-09-PLAN.md — B7 tailwind-merge extension and guard G5
- [x] 66.2-10-PLAN.md — Wave 1 Gate
- [x] 66.2-11-PLAN.md — D-20 var-reference rewrite (W2)
- [x] 66.2-12-PLAN.md — Source scoping (B9) and owner loading skeleton (B10)
- [x] 66.2-13-PLAN.md — W2 default-duplicate and dead-code sweep
- [x] 66.2-14-PLAN.md — Selector citations, true globals.css comments, C12d and guard G7
- [x] 66.2-15-PLAN.md — Wave 2 Gate
- [x] 66.2-16-PLAN.md — W3 token restructure (D-23/D-24)
- [x] 66.2-17-PLAN.md — Wave 3 Gate
- [x] 66.2-18-PLAN.md — W4 canonical classes codemod and guard G8
- [x] 66.2-19-PLAN.md — Wave 4 Gate
- [x] 66.2-20-PLAN.md — Wave-5 registry re-fetch and data-slot sync
- [x] 66.2-21-PLAN.md — Wave-5 visible data-slot and sync fixes
- [x] 66.2-22-PLAN.md — Button v4 contract
- [x] 66.2-23-PLAN.md — AlertDialog Action/Cancel sync and destructive variant migration
- [x] 66.2-24-PLAN.md — Tooltip sync and root TooltipProvider
- [x] 66.2-25-PLAN.md — Chart stroke selectors and public Recharts tooltip types
- [x] 66.2-26-PLAN.md — Remaining wave-5 sync (dropdown-menu, slider, progress, sonner, mobile-nav)
- [x] 66.2-27-PLAN.md — BlurFade never-invisible mount entrance (C12c, D-30)
- [x] 66.2-28-PLAN.md — BorderBeam inline keyframes, GridPattern and badge space fix
- [x] 66.2-29-PLAN.md — Wave 5 Gate
- [x] 66.2-30-PLAN.md — Wave 6 Step 0 sidebar evidence
- [x] 66.2-31-PLAN.md — W6 Foundations (brand sidebar tokens, sidebar_state module, use-mobile)
- [x] 66.2-32-PLAN.md — W6 vendor sidebar.tsx
- [x] 66.2-33-PLAN.md — Shell host
- [x] 66.2-34-PLAN.md — MainNav on the canonical sidebar
- [x] 66.2-35-PLAN.md — Dock + tour
- [x] 66.2-36-PLAN.md — E2E spec for the owner Sidebar
- [x] 66.2-37-PLAN.md — Final Gate (Wave 6 Exit)
- [x] 66.2-38-PLAN.md — Owner Review Checkpoints CP-1..CP-5
- [x] 66.2-39-PLAN.md — Final: CP decisions applied, freeze, PR and merge gates

**UI hint**: yes

### Phase 66.3: Lease and analytics fixes (INSERTED) (completed 2026-12-01, #1142)

**Goal**: The lease detail page and analytics overview read correctly and offer the actions an owner looks for there; the printable rental application claims no screening the product does not do.
**Depends on**: Phase 66.2 (merged); QA 2026-11-29 work merged as #1140
**Requirements**: FIX-01, FIX-02, FIX-03, FIX-04, FIX-05, FIX-06
**Success Criteria** (what must be TRUE):
  1. The lease Terms tab shows no stray "0" (no `{0 && …}` render) for pets or any other zero-valued term
  2. The lease Timeline dates events correctly ("Today" only for today, in the owner's local date) and shows signature, renewal, termination and ledger events, not only "Lease Created"
  3. The analytics overview shows "Unchanged" (not "0.0 pts"/"0%") for an unchanged figure, through the same helper the dashboard KPIs use
  4. Analytics overview labels use the app's own terms (charges, balance, tenants), not "Unpaid invoice total", "Outstanding invoices", "Tenants monitored"
  5. An active lease's detail page offers Renew and Terminate (same dialogs as the leases list row menu)
  6. The printable Rental Application form's "background-check authorization" wording is reviewed against the no-screening scope and either reworded or justified (marketing-copy guard passes)
**Plans**: 12 plans

Plans:
- [x] 66.3-01-PLAN.md — Phase branch + FIX-01 boolean Utilities guard, unit-line null parts, static JSX-guard test
- [x] 66.3-02-PLAN.md — FIX-02 lease lifecycle trigger migration (authored, orphan dropped) + typed `leaseQueries.history`
- [x] 66.3-03-PLAN.md — FIX-02 shared local-day timeline time helpers + lease timeline row contract
- [x] 66.3-04-PLAN.md — FIX-02 timeline events from signatures, lifecycle rows and the ledger; loading/error/cap states
- [x] 66.3-05-PLAN.md — FIX-03 describeTrend at display precision + shared MetricTrendChip on the overview; Occupied Units label
- [x] 66.3-06-PLAN.md — FIX-03 sweep: Expenses YoY "Unchanged", PortfolioTrends/TrendPill dead code removed
- [x] 66.3-07-PLAN.md — FIX-04 Payment Summary labels on screen and in the export-report mirror
- [x] 66.3-08-PLAN.md — FIX-05 Renew/Terminate in the lease detail header; terminate refreshes the detail
- [x] 66.3-09-PLAN.md — FIX-06 background-check field removed, neutral template defaults and footer, copy-guard entries
- [x] 66.3-10-PLAN.md — Owner-gated production migration apply, ledger reconcile, rolled-back precedence probes
- [x] 66.3-11-PLAN.md — Phase gates, Aikido scan, Claude in Chrome verification on :3050
- [x] 66.3-12-PLAN.md — Owner go-ahead PR, CI + perfect-PR loop, post-merge export-report redeploy

**UI hint**: yes

### Phase 66.3.1: Owner-local dates and unit whitespace (INSERTED)

**Goal**: Every "today", "this month" and "year to date" an owner sees is the owner's own calendar day, not the database server's UTC day (which runs a day ahead after 6 PM CST). Unit numbers and property names are stored trimmed, so "4B" and "4B<TAB>" are the same unit.
**Depends on**: Phase 66.3 (merged #1142, follow-ups #1153)
**Requirements**: DATE-01, DATE-02, DATE-03, UNIT-01, UNIT-02
**Source**: Chrome verification of 66.3 (2026-11-30: Reports → Expenses read "Jan 1 to Dec 1, 2025" at 18:45 CST) and the #1142/#1153 reviews.
**Success Criteria** (what must be TRUE):
  1. At 18:00–23:59 CST, every owner-facing figure bounded by "today" (dashboard KPIs and trends, collection rate, analytics and report periods, expenses year to date and year over year, ledger summary and late status) uses the owner's local date, sent by the browser; no owner RPC relies on Postgres `current_date` or `now()::date` for the owner's day
  2. Reversing a charge or receipt dates the reversal on the owner's local day
  3. Server-side jobs (expire_leases, rent charge generation, reminders) keep their UTC schedule, with the chosen day documented
  4. Unit numbers and property names are trimmed on every write by one shared SQL function that trims exactly what JavaScript's `String.prototype.trim` trims; existing rows are normalized
  5. The units uniqueness index treats "4B" and "4B<TAB>" as the same unit, and the lifecycle trigger uses the shared trim function
**Plans**: 13 plans

Plans:
- [x] 66.3.1-01-PLAN.md — Migration A1: owner_local_day clamp helper + the five dashboard-family RPCs with p_today, V-3 migration guard, replay signature strings
- [x] 66.3.1-02-PLAN.md — Migration B: js_trim (granted to authenticated/service_role), trim triggers, guarded backfill, units index on lower(js_trim()), lifecycle trigger; parity and units integration tests
- [x] 66.3.1-03-PLAN.md — V-2 p_today source-scan guard, useLocalToday hook, Reports -> Expenses YTD fix, cache buster v18, Edge resolveOwnerToday + export/PDF day
- [x] 66.3.1-04-PLAN.md — Migration A2: expense summary, financial overview, revenue/occupancy trends, maintenance and property-performance RPCs with p_today
- [x] 66.3.1-05-PLAN.md — Migration A3: collection rate, ledger summary, reversals with p_today; UTC-day comments on the server jobs; V-3 completeness; reversal-date integration test
- [x] 66.3.1-06-PLAN.md — Dashboard payload, revenue chart, collection rate and rent ledger (summary, late badges, reversals) on the owner's day
- [x] 66.3.1-07-PLAN.md — Financial statements, report builder and report leaves on the owner's day
- [x] 66.3.1-08-PLAN.md — Analytics pages and the property Performance card on the owner's day
- [x] 66.3.1-09-PLAN.md — Year-end/tax-documents and financial-analytics page/export twins with p_today; Deno handler tests
- [x] 66.3.1-10-PLAN.md — Replay fixture local-day-and-trim (authenticated unit insert, day clamp, reversal date, ACLs), assertion, CLI, workflow step, mutation-sweep rows
- [x] 66.3.1-11-PLAN.md — V-2 made absolute, full gates, local migration replay, Aikido scan
- [x] 66.3.1-12-PLAN.md — Owner-gated production apply (A1-A3, B), ledger reconcile, md5 fidelity, ACL/DATE-03 sweeps, rolled-back probes, db:types fix + regen, integration runs
- [x] 66.3.1-13-PLAN.md — Claude in Chrome verification, owner go-ahead PR, CI + perfect-PR loop, post-merge export-report/generate-pdf deploy

### Phase 66.4: Record any expense (INSERTED)

**Goal**: An owner can record every rental cost, not only repairs: property-level expenses with a category, optional unit/lease link, recurring entries and receipt attachments, so net income and the tax summary count every cost.
**Depends on**: Phase 66.3
**Requirements**: EXP-01, EXP-02, EXP-03, EXP-04, EXP-05, EXP-06
**Success Criteria** (what must be TRUE):
  1. Owner can record an expense against a property (optionally a unit) with no maintenance request: amount, date, payee, category, description
  2. Categories cover what landlords actually pay (mortgage interest, insurance, property tax, HOA, utilities, management fees, repairs, supplies, legal/professional, advertising, travel, other) and are ready to map to Schedule E lines (Phase 70)
  3. Owner can set an expense to recur (monthly/quarterly/yearly) and the entries appear without retyping
  4. Owner can attach a receipt (photo or PDF) to an expense through the existing document upload rail, counted against the storage quota
  5. Maintenance-linked expenses keep working and gain the property/category the rest have; existing rows are backfilled from their request's property
  6. Every report that reads expenses (income statement, cash flow, expenses, tax documents, year-end, property performance, analytics) counts the new expenses, with no double count
**Plans**: 22 plans

Plans:
- [x] 66.4-01-PLAN.md — Shared category leaf (_shared/expense-categories.ts) and the expense/recurrence zod schemas with the Postgres-equal 12-month bound
- [x] 66.4-02-PLAN.md — Migration M1: widen expenses (owner, property, unit, category), guarded backfill, derive-and-check trigger, request-unit propagation, owner-keyed RLS; parity and ordering tests
- [x] 66.4-03-PLAN.md — Migration M2: expense_recurrences (C-8 grants), anchored clamp helper, create_expense_recurrence, 05:15 UTC generator cron, squat guard, GDPR stop
- [x] 66.4-04-PLAN.md — Migration M3 (storage policies, orphan cleanup, storage_object_owner expense branch) and the documents rail (expense entity, receipt upsert, embedded DocumentsSection)
- [x] 66.4-05-PLAN.md — Migration M4: the five readers read expenses directly (maintenance analytics stays maintenance-only); static guard
- [x] 66.4-06-PLAN.md — Replay fixture migration-replay-expenses.sql and the tested assertExpenses verdict
- [x] 66.4-07-PLAN.md — Replay wiring (CLI, workflow, mutation sweep) and category-slug expectations in the existing fixtures
- [x] 66.4-08-PLAN.md — Production integration tests (owner-keyed RLS, receipts, D-31 readers, RPC grants, GDPR) and the complete GDPR export
- [x] 66.4-09-PLAN.md — Tax-year and financial-analytics builders, export-report and generate-pdf, tax documents and report-data by category
- [x] 66.4-10-PLAN.md — Category labels in the financial, report and analytics factories; cache buster v19
- [x] 66.4-11-PLAN.md — Report, analytics and marketing copy by category; lease-profitability note
- [x] 66.4-12-PLAN.md — Pre-apply gates, local replay of the whole chain, Aikido
- [x] 66.4-13-PLAN.md — Owner-gated production apply of M1-M3, fidelity, grants, probes, integration runs
- [x] 66.4-14-PLAN.md — Regenerate types; expense write factory and fan-out; maintenance dialog off the direct insert
- [x] 66.4-15-PLAN.md — Expense read layer with filters and typed mappers; recurring-rule factory with p_today
- [x] 66.4-16-PLAN.md — ExpenseDialog for every entry point with Repeat and the receipts step; maintenance card on it
- [x] 66.4-17-PLAN.md — Recurring tab: rules card, edit dialog, stop
- [x] 66.4-18-PLAN.md — Property detail Expenses card; category-based read-only Expense Report and CSV
- [x] 66.4-19-PLAN.md — /expenses page (virtualized list, URL filters, tabs), route gating, nav and Expense Report rename
- [x] 66.4-20-PLAN.md — Final gates, second local replay, Aikido, validation audit
- [x] 66.4-21-PLAN.md — Owner-gated production apply of M4, fidelity, probes, D-31 integration
- [x] 66.4-22-PLAN.md — Claude in Chrome verification, owner go-ahead PR, CI + perfect-PR loop, post-merge Edge deploys (PR #1156 merged 2026-12-12, 03526c1f4)
**Research flag**: schema shape (widen `expenses` and relax `maintenance_request_id NOT NULL` vs a new table), RLS (expenses has no `owner_user_id` today; it joins through maintenance), and every reader in `src/` and SQL (`get_expense_summary`, `get_financial_overview`, property performance, tax/year-end) must be enumerated before planning.
**UI hint**: yes

### Phase 66.5: Rent roll and late-rent alerts (INSERTED)

**Goal**: An owner sees who owes what across the whole portfolio on one page per month, is alerted when rent goes late, and can send a late notice to the tenant in one step.
**Depends on**: Phase 66.4 (shared money/reporting surfaces); Phase 55 ledger
**Requirements**: ROLL-01, ROLL-02, ROLL-03, ROLL-04
**Success Criteria** (what must be TRUE):
  1. A rent roll page lists every unit for a chosen month: tenant, lease, rent due, received, balance and days late, from the ledger (not scheduled rent), with totals and CSV/PDF export
  2. Rent that passes its lease's grace period without full payment raises an in-app notification and (opt-out-able) owner email, exactly once per charge, through the existing notification/Resend rails
  3. From a late row the owner can generate the Tenant Notice (late rent) prefilled from the lease and ledger, save it to the vault, and email it to the tenant (no tenant login; suppression honored)
  4. Untracked leases (no ledger) are shown as such, never as $0 owed
**Plans**: 26 plans

Plans:
- [x] 66.5-01-PLAN.md — Ledger-core migration: shared rent_charge_is_late helper, summary re-created on it, rent_receipts_insert fix (D-29), rent_late notification type; prod baseline
- [x] 66.5-02-PLAN.md — tenant_notices migration (owner read-only) and the tenant_notice gate_events value; admin label
- [x] 66.5-03-PLAN.md — Shared owner email gate (_shared/owner-email-gate) with category parameter; send-lease-reminders on it
- [x] 66.5-04-PLAN.md — Late rent notice HTML builder, shared browser escapeHtml, lateFeeTerms moved to src/lib
- [x] 66.5-05-PLAN.md — Addressable lease detail tabs (?tab=ledger) with scroll-on-open
- [x] 66.5-06-PLAN.md — Extracted MetricCard, labelled export buttons, rent_late notification visual
- [x] 66.5-07-PLAN.md — get_rent_roll RPC migration (owner-scoped DEFINER, null-not-zero for untracked)
- [x] 66.5-08-PLAN.md — rent_late_alerts migration: once-only queue with in-app notice, claim, drain invoker, rent_late setting, flag; crons left unscheduled (D-32)
- [x] 66.5-09-PLAN.md — Replay fixture and tested assertRentRoll
- [x] 66.5-10-PLAN.md — send-rent-late-alerts Edge Function (email only, flag-gated, idempotent)
- [x] 66.5-11-PLAN.md — Replay fixture and tested assertRentLateAlerts; CLI, workflow and mutation-sweep wiring
- [x] 66.5-12-PLAN.md — send-tenant-notice Edge Function (owner of lease and document, suppression, tier gate, rate limit)
- [x] 66.5-13-PLAN.md — Pre-apply gates, local replay of the whole chain, Aikido
- [x] 66.5-14-PLAN.md — Owner-gated production apply of the four migrations, fidelity, probes, types regeneration
- [x] 66.5-15-PLAN.md — Production RLS/integration tests for the roll, receipts fix, alerts and notices
- [x] 66.5-16-PLAN.md — Rent roll data layer: keys, zod mapper, ledger and lease invalidation
- [x] 66.5-17-PLAN.md — Late Rent email toggle in Settings > Notifications
- [x] 66.5-18-PLAN.md — Rent roll status, virtualized grouped table, CSV and PDF exports, URL month picker
- [x] 66.5-19-PLAN.md — /rent-roll page, private route, breadcrumb and reflow pins in the same commit
- [x] 66.5-20-PLAN.md — Sidebar, command palette and Reports hub entries; owner-axe e2e smoke
- [x] 66.5-21-PLAN.md — Tenant notice data layer and LateNoticeDialog (download, save, save and email)
- [x] 66.5-22-PLAN.md — Late notice from the ledger tab and late rent roll rows
- [x] 66.5-23-PLAN.md — Final gates, Aikido, validation sign-off
- [x] 66.5-24-PLAN.md — Owner go-ahead for QA writes, Claude in Chrome verification, owner go-ahead PR, CI + perfect-PR loop (PR #1171; gate waived by the owner after review cycle 6, 2026-12-18)
- [x] 66.5-25-PLAN.md — Post-merge Edge deploys, drain secret, owner-approved migration scheduling the 06:20/06:45 UTC jobs (D-32) (2026-12-18: functions deployed from 44139b230, 20261218182904 schedule applied)
- [x] 66.5-26-PLAN.md — Verified late-rent and tenant notice sends, delivery flag flip, QA cleanup
**Note**: the emailed notice should write into Phase 67's communication log once that ships; until then it records a vault document and send date.
**UI hint**: yes

### Phase 66.5.1: Campaign follow-ups (INSERTED)

**Goal**: Nothing left over from the pre-campaign fix list or the late-December checks is still open.
**Depends on**: Phase 66.5
**Requirements**: LEFT-01, LEFT-02, LEFT-03, LEFT-04, LEFT-05, LEFT-06, LEFT-07, LEFT-08
**Success Criteria** (what must be TRUE):
  1. Creating and editing a maintenance request follow the same database ownership rules
  2. The import dialogs offer the template download without the "CSV Requirements" block
  3. Completing a maintenance request asks for the actual cost and a note, and offers to record the cost as an expense
  4. A bulk action raises one grouped notification, not one per record
  5. Phone numbers are stored in E.164 and shown the same way everywhere
  6. The PDF preview's close button is clear of the viewer's own toolbar
  7. Dates shown from timestamps use the owner's local day
  8. Two dashboard glitches from 66.2's deferred items are re-checked, and fixed if they still happen: the command palette losing a navigation, and the "Getting Started" dialog flashing
**Plans**: none; each requirement shipped as its own PR (#1204 to #1207, #1209 to #1213)
**UI hint**: yes

### Phase 66.6: Security deposit tracking (INSERTED)

**Goal**: An owner can account for every security deposit from receipt to return: held amount, itemized deductions at move-out tied to the move-out inspection, amount returned, and a deduction letter with the state's return deadline shown.
**Depends on**: Phase 66.4 (deductions may reference repair expenses); existing inspections and tenant move-out record
**Requirements**: DEP-01, DEP-02, DEP-03, DEP-04
**Success Criteria** (what must be TRUE):
  1. Each lease records the deposit actually received (amount, date, where held), separate from the lease's agreed deposit and kept out of rent income
  2. At move-out the owner itemizes deductions (linked to move-out inspection findings and photos where they exist) and records the amount returned and date
  3. The app produces an itemized deduction letter PDF saved to the vault, with the return deadline for the lease's governing state shown (curated state data, "not legal advice" copy)
  4. Deposits held appear as a liability (balance sheet) and returns/deductions flow correctly into reports
**Plans**: 4 plans, one PR each (see 66.6-CONTEXT.md)
- [x] 66.6-01: record a deposit received and show the amount held
- [x] 66.6-02: itemize deductions and record the return
- [x] 66.6-03: deposits in the balance sheet, income statement and cash flow
- [x] 66.6-04: state return rule, due date and the deduction letter
- [x] PDFs print without their styling (found 2026-12-25 on the live deposit letter): the PDF service (Stirling-PDF) removes `<style>` blocks and keeps only `style` attributes, so table borders, bold totals and right-aligned amounts are lost, and pages come out A4 instead of US Letter. Every document built with a `<style>` block and sent to `generate-pdf` is affected. Fix it once in `generate-pdf` by writing the rules onto the elements, and check each document's PDF live. Do not turn off the service's sanitizer.
- [x] Signing in with Google drops the page the owner was heading to (`login-oauth.tsx` sends a bare `/auth/callback`), so they land on the dashboard. Signing in with a password keeps it.
- [x] Left over from 66.6-03: the year-end report, tax documents and tax preparation export show deposit money kept for cleaning, damage or other reasons on its own line, counted in net income. Money kept for rent owed stays in rent received, never counted twice.

**Research flag**: per-state deposit return deadlines and itemization rules (curated launch set, same approach and counsel caveat as Phase 68).
**UI hint**: yes

### Phase 66.7: Bank statement CSV import (INSERTED)

**Goal**: An owner can import a bank statement CSV and match its deposits to ledger receipts and its debits to expenses, so the books reconcile without retyping. Bookkeeping only: no bank connection, no money movement.
**Depends on**: Phase 66.4 (expenses to match/create), Phase 55 ledger (receipts to match)
**Requirements**: BANK-01, BANK-02, BANK-03
**Success Criteria** (what must be TRUE):
  1. Owner can upload a CSV from a bank (column mapping for date, description, amount/debit/credit; common bank formats preset) and preview the parsed rows
  2. Deposits are suggested as matches to open ledger charges/receipts and debits as expenses (category guessed from payee history), each confirmed by the owner; nothing is recorded without confirmation
  3. Re-importing an overlapping statement never duplicates a transaction (stable row fingerprint), and every imported row is traceable to its file
**Plans**: 4 plans, one PR each (see 66.7-CONTEXT.md)
- [x] 66.7-01: read bank files, choose columns, preview (BANK-01)
- [x] 66.7-02: save rows, skip repeats, remove an import (BANK-03)
- [x] 66.7-03: match deposits to rent (BANK-02)
- [x] 66.7-04: match withdrawals to expenses, menu entry, help article (BANK-02)
**UI hint**: yes

### Phase 66.8: Campaign analytics (INSERTED)

**Goal**: The admin can see what happened to every lead an ad brought, and what each campaign cost against what it earned.
**Depends on**: Sign-up attribution (#1179, #1180); Meta pixel and Conversions API (#1174)
**Requirements**: CAMP-01, CAMP-02, CAMP-03, CAMP-04, CAMP-05, CAMP-06
**Success Criteria** (what must be TRUE):
  1. An admin leads view lists each sign-up with its campaign, activation steps, trial end, status, plan and revenue, filterable by campaign, with a per-lead timeline
  2. Visits, sign-ups, confirmed, activated and paid are shown by campaign, ad set and ad, with weekly cohorts and their trial-to-paid rate
  3. Meta spend can be imported (weekly CSV first) to show cost per sign-up, per activated lead and per paying customer
  4. Stripe webhooks report StartTrial and Subscribe to Meta
**Plans**: 7 plans, one PR each (see 66.8-CONTEXT.md)
- [x] 66.8-01: record ad visits, with ad set and ad on every event
- [x] 66.8-02: record subscription payments
- [x] 66.8-03: leads view (CAMP-01)
- [x] 66.8-04: campaign funnel and weekly cohorts (CAMP-02)
- [x] 66.8-05: ad spend import and cost per result (CAMP-03)
- [x] 66.8-06: StartTrial and Subscribe to Meta (CAMP-04)
- [x] 66.8-07: where visitors stop in the sign-up form (CAMP-05, added 2026-12-25)
- [x] 66.8-08: how a campaign visit left its landing page (CAMP-06, added 2026-12-29), before the ad that follows January 4
**Decided**: built on the existing event tracker, no new vendor; "activated" means a property plus a lease, or rent tracking started; first and last touch both stored, first touch leads.
**UI hint**: yes

### Phase 67: Tenant Communication Log
**Goal**: Owner has an owner-side communication history on each tenant record — manually logged notes/calls plus email sent from the app that auto-logs — with no two-way tenant messaging surface.
**Depends on**: Phase 52 (notification write-path) + Phase 53 (Resend delivery rail)
**Requirements**: COMMS-01, COMMS-02, COMMS-03
**Success Criteria** (what must be TRUE):
  1. Owner can log a communication (note / call summary) on a tenant record with timestamp and type
  2. Owner can send an email to a tenant from the app via the Resend rail, auto-logged to the communication history and honoring suppression
  3. Tenant detail shows the full communication history chronologically
**Decisions** (2026-12-26): one `tenant_communications` table, never edited, only a hand-logged entry deletable; the emailed late notices stay in `tenant_notices` and show through the `tenant_communication_history` view; emails go out through `send-tenant-email` (Growth and Max, 50 a day, 10 on trial, replies to the owner, never styled as TenantFlow's own). Applied as migration `20261227002515`; `send-tenant-email` and `export-user-data` deployed 2026-12-26.
**Plans**: none; built directly (#1239)
**UI hint**: yes

### Phase 70: Schedule E Expense Intelligence
**Goal**: Expense categories map to the canonical Schedule E line set, owners can attach receipt photos (metered against storage), a Schedule E annual report exports through the hub, and the expenses money-type mismatch is reconciled without a 100× regression.
**Depends on**: Phase 66.4 (categorised property-level expenses and receipts now exist) + Phase 56 (export rides the reporting-hub export rails)
**Requirements**: TAX-01, TAX-02, TAX-03, TAX-04
**Success Criteria** (what must be TRUE):
  1. Expense categories map to the canonical Schedule E line set (lines 5–19, Stessa/Landlord Studio-aligned)
  2. Owner can attach a receipt photo to an expense via the existing upload rail, counting toward the storage quota
  3. Owner can export a Schedule E-grouped annual report through the reporting hub export rails
  4. The prod `expenses.amount integer` vs `numeric(10,2)` convention is resolved at schema time with exact conversion (no 100× class regressions)
**Decisions** (2026-12-26): built before Phase 68 at the owner's request, with no database change. TAX-02 was met by EXP-04, and TAX-04 by `expenses.amount` already being `numeric(10,2)`. The report is `/reports/schedule-e` (`src/lib/reports/schedule-e.ts`), on every plan, its CSV and PDF made in the browser as the rent roll's are. Lines were read from the printed 2025 and 2026 forms: 2026 split line 13, so other interest is 13 through 2025 and 13b from 2026. Depreciation and kept deposits are left out and the page says so. Re-check the form each December.
**Plans**: none; built directly
**UI hint**: yes

### Phase 68: State-Aware Notice Library (SHELVED)
**Status**: shelved by the owner on 2026-12-29 and not part of v10.0. Kept as the starting point for a later milestone.
**Goal**: Owner can generate state-aware notices on the lease-template rails for a curated launch set of states, every notice carrying counsel-reviewed disclaimer copy, saved to the vault with a recordable service date.
**Depends on**: Phase 67 (notice delivery events write into the comms log); lease-template/PDF rails proven stable
**Requirements**: NOTICE-01, NOTICE-02, NOTICE-03
**Success Criteria** (what must be TRUE):
  1. Owner can generate state-aware notices (pay-or-quit, cure-or-quit, notice-of-entry, non-renewal) for a curated launch set of states on the lease-template rails
  2. Every generated notice carries counsel-reviewed "not legal advice — consult an attorney" disclaimer copy
  3. Generated notices save to the document vault against the lease/tenant with a recordable service/delivery date
**Plans**: TBD
**Gate**: NOTICE-02 ship-time counsel-review — disclaimer language and per-state template data must pass counsel review before merge.
**Research flag**: `/gsd-plan-phase 59 --research-phase` — per-state notice-period data + UPL-safe disclaimer language are jurisdiction-specific (MEDIUM confidence); align with the resolved ToS governing-law jurisdiction (Texas, MKTUI-02).
**UI hint**: yes

### Phase 69: Compliance & Key-Date Tracking
**Goal**: Owner can track key property dates and receive reminders through the exact same queue-drain-Resend rail proven in Phase 53, with each date attachable to the document vault.
**Depends on**: Phase 53 (reuses the reminder-drain/suppression infrastructure) + Phase 52 (in-app reminders)
**Requirements**: COMPLY-01, COMPLY-02
**Success Criteria** (what must be TRUE):
  1. Owner can track key dates per property (insurance expiry, license/registration renewal, property tax, inspection cadence) surfaced on a calendar/dashboard view
  2. Upcoming key dates trigger reminders through the shared reminder rail (email + in-app, exactly-once, suppression-honoring)
**Plans**: 2 plans, one PR each (see 69-CONTEXT.md)
- [x] 69-01: key dates on a property and the dashboard (COMPLY-01)
- [x] 69-02: reminders in the app and by email, and key dates in the data download (COMPLY-02)
**Order**: started before phase 68, whose wording waits on a lawyer's review.
**UI hint**: yes

### Phase 69.1: Legal and consent (INSERTED)
**Goal**: What the site asks people to agree to, tells them and keeps about them matches what the product does.
**Depends on**: Nothing. Runs next, because an ad is already sending visitors to the site (owner, 2026-12-27; from an outside audit of the live site, each finding checked against the code)
**Requirements**: LEGAL-01, LEGAL-02, LEGAL-03, LEGAL-04, LEGAL-05
**Success Criteria** (what must be TRUE):
  1. Sign-up by email and by Google shows "By creating an account you agree to" with links to the Terms and Privacy Policy, and the accepted version and date are saved
  2. Every page that runs Meta's pixel shows a clear notice that links to the opt-out; visitors in the EU and UK are asked first, and the pixel stays off until they accept
  3. The privacy policy lists the `tenantflow_theme_mode` cookie, what applicants submit (income, employer, references) and what signing records (IP address), and `/apply` and `/sign` link to it
  4. Deleting an account removes the sign-in email, emergency contact and photo file, and the records it keeps have a stated end date
  5. The Terms name the legal entity and a mailing address, and `/refund-policy` covers monthly, annual, trial and accidental charges
**Gate**: the owner supplies the entity name and mailing address; the deletion change and the acceptance record need the owner's yes before they go live.
**Plans**: 2 plans
- [x] 69.1-01 (#1249): the pages and the notice: agreement text at sign-up, the Meta notice and the question for EEA, UK and Swiss visitors, privacy policy additions, `/refund-policy`, entity and address in the Terms (LEGAL-02, LEGAL-03, LEGAL-05)
- [x] 69.1-02: the database: the accepted version and date saved, account deletion that removes the sign-in account, emergency contact and photo file, an end date for kept records, and what happens to a running subscription (LEGAL-01, LEGAL-04). Also the mailing address in trial emails
- [x] Follow-up: the campaign record and visit id are stored in the browser of European visitors without asking; decide whether they wait for the same yes as the pixel (they do, 2026-12-30)
**UI hint**: yes

### Phase 71: Scheduled Owner Digest
**Goal**: Owner receives a monthly email digest built from real ledger-backed numbers, delivered exactly once with opt-out honored, reusing the proven drain + PDF rails.
**Depends on**: Phase 55 (ledger actuals) + Phase 56 (single revenue definition) + Phase 53 (drain pattern)
**Requirements**: DIGEST-01, DIGEST-02
**Success Criteria** (what must be TRUE):
  1. Owner receives a monthly email digest covering occupancy, collected vs scheduled rent from the ledger, expiring leases, and open maintenance, with opt-out via notification settings
  2. Digest generation is per-owner batched on the pg_cron → Edge Function → Resend rail with exactly-once delivery and suppression honoring
**Plans**: 1
- [x] 71-01: the monthly summary email, its log, its settings switch and the hourly job over days 1 to 3 (live with sending off)
- [x] Turn sending on (`owner_digest.enabled`): on since 2026-12-28, first automatic send January 1 2027

### Phase 72: Unit Turnover Workflow
**Goal**: Owner can run a unit turnover that chains inspection → maintenance → deposit worksheet → unit-ready as an advisory (non-gating) orchestration over five existing subsystems, built last so every subsystem it chains already exists.
**Depends on**: Phase 66.6 (deposit accounting; Phase 55 shipped the rent ledger only), Phase 66 (optional re-lease application link), 52 (notifications), plus existing inspection/maintenance/lease subsystems
**Requirements**: TURN-01, TURN-02, TURN-03
**Success Criteria** (what must be TRUE):
  1. Owner can start a turnover for a unit that chains a move-out inspection into maintenance requests auto-drafted from flagged rooms
  2. Turnover produces a deposit-deduction worksheet from inspection findings, saved to the document vault
  3. Turnover completes into unit-ready status with an optional next step (new lease or application link)
**Plans**: 1
- [x] 72-01: a turnover checklist per lease at `/leases/[id]/turnover` (move-out day, inspection, repairs, deposit, unit ready). Steps are read from the records themselves and never gate. The deposit worksheet is the deposit letter, with a deduction started from each flagged room
**UI hint**: yes

### Phase 73: Claims Alignment & Marketing Truth
**Goal**: The milestone's core promise is verified — every claim sold on the marketing surface now maps to shipped code — by confirming-or-softening the support claims (owner decision) and sweeping marketing/pricing to truthfully reflect the shipped v10.0 capabilities.
**Depends on**: All prior v10.0 phases (marketing reflects everything shipped)
**Requirements**: HONEST-03, HONEST-04, HONEST-05
**Success Criteria** (what must be TRUE):
  1. Growth/Max support claims (phone support, dedicated account manager) are either confirmed operationally real by the owner or the pricing/marketing copy is softened to match reality
  2. Marketing/pricing surfaces truthfully reflect the shipped v10.0 capabilities (renewal reminders now real, e-sign metering real, storage quotas real, notification center, rent ledger, rental applications)
  3. Nothing on the site implies customers TenantFlow does not have (quotes removed 2026-12-27; add one only from a real customer, in their words, with written approval)
  4. The FAQ no longer says "risk-free", and the seven unused files in `public/images/` are deleted
  5. The review ratings on the three compare pages are re-read (RentRedi's prices were on 2026-12-27, its ratings were not)
**Plans**: 1 plan

Plans:
- [x] 73-01: Wording that implied customers or results removed (FAQ, help, compare, the "Most Popular" badge now "Recommended"), response-time promise removed from the security policy, December features added to the features page and product facts, ratings dated apart from prices, seven unused pictures deleted, banned phrases added to the copy test
**Gate**: HONEST-03 owner decision — surface phone-support / dedicated-AM staffing reality as a `/gsd-discuss-phase 64` input; the copy direction (confirm vs soften) is an owner call, not a blocker to the rest of the milestone.
**UI hint**: yes

### Phase 74: Database hardening
**Goal**: The database's security-definer functions follow the strictest documented pattern, as defense in depth.
**Depends on**: Nothing; last so that it covers functions the earlier phases add
**Requirements**: HARD-01, HARD-02, HARD-03
**Success Criteria** (what must be TRUE):
  1. No security-definer function can be pointed at another object: each runs on an empty `search_path`, or names `pg_temp` last on a path only `postgres` may create in (decided 2026-12-28: an empty path on the rest would rewrite about 160 live bodies for the same protection)
  2. Owner guards that compare with `auth.uid()` use `IS DISTINCT FROM`
  3. Trigger functions carry no EXECUTE grant for anon
**Plans**: 1 plan

Plans:
- [x] 74-01: One migration names `pg_temp` last for every security-definer function on an open path, makes 28 owner guards refuse a caller with no user (five let the report functions' service key through by name), and revokes EXECUTE on seven trigger functions; a test holds later migrations to the same rules

## Dated and Owner Items

Not phases, but part of this milestone: it does not close while one is open.

**On a date**
- [ ] Around 2026-12-26: check the first ad's results; it ends 2027-01-04
- [ ] First sign-up from the ad: confirm the welcome email arrived
- [ ] Around 2027-01-18: schedule the 28 approved Facebook posts, then draft posts for newer articles for the owner to review
- [ ] After 2027-01-04: decide what to change from where the ad's sign-ups stopped (Phase 66.6 started early, owner 2026-12-24)

**Owner decisions**
- [x] Storage plan limits: on since 2026-12-29 (#1267)
- [ ] Branch protection: whether admins must pass the required checks too (SECURITY.md documents the current choice)
- [x] HONEST-03 (owner, 2026-11-24: no phone line, no account manager; email support only, and the site says so)
- [ ] Read the Capterra and G2 ratings for Buildium, AppFolio and RentRedi by hand and update `ratingsCheckedAt` (both sites refuse automated readers; the pages say November 2026 until then, and a test fails in late May 2027)

**Owner tasks**
- [x] Legal entity name and mailing address for the Terms (Phase 69.1; supplied 2026-12-28)
- [x] Whether existing users were emailed about the Meta tracking: there are no existing users to email (owner, 2026-12-28)
- [ ] Trademark search for the name and logo
- [x] One full sign-in with Google (2026-12-25)
- [ ] Pin a featured post on the Facebook page and ask beta users for reviews
- [ ] Upload one photo per property in the demo account

**Small fixes**
- [x] A plan-limit refusal (PaywallError, such as a premium report on Starter) opens a Sentry issue and emails an alert; log it as an expected refusal instead (found 2026-12-25, fixed 2026-12-26 in #1237)
- [ ] Re-index the blog writer's product facts from `src/lib/seo/llms-full-facts.ts`, which now names bank import, deposits, notices and expenses, and check the n8n writer's own fact list for the same gaps (writes production, ask first; found 2026-12-26)
- [x] (in 74-01) Revoke EXECUTE on the trigger function `enforce_storage_quota()` from anon and authenticated (security advisor, 2026-12-26; every other trigger function is already revoked)
- [ ] When a phase ships a feature, add its row to `src/config/plan-features.ts` and its sentence to `llms-full-facts.ts` in the same PR (Phase 67's communication log changes the "keeps no communication log" lines)
- [x] The two-account tests in `tests/integration/rls` cover the security deposit and bank import tables and functions (2026-12-26)
- [x] Mark a notification unread again, from the inbox and the bell (NOTIF-03, found 2026-12-28)
- [x] Raise an in-app notification when the monthly summary is sent, with its own notification type (NOTIF-04, found 2026-12-28)
- [x] Keep an e-sign send in the monthly count when its lease is deleted: the lease reference is cleared and the row stays. The app never deletes a lease outright (METER-01, found 2026-12-28)
- [x] Retire the unused `bulk-imports` storage bucket: imports read the file in the browser now. Its two old files were deleted with the owner's approval (METER-03, found 2026-12-28)
- [x] Add a way in to inspections: sidebar, command search, and the lease page (HONEST-04, milestone audit and fixed 2026-12-29)
- [x] Leave deleted leases out of the tenant page and tenants list, and refresh the tenant page after every lease change (milestone audit and fixed 2026-12-29)
- [x] Upload browser source maps to Sentry again: `sourcemaps.assets` in `next.config.ts` matches nothing (milestone audit and fixed 2026-12-29)
- [x] Show "not found" for a lease that does not exist, without reporting an error (milestone audit and fixed 2026-12-29)
- [x] Smaller audit items: privacy and help lists of kept and exported records, chart refresh after lease edits, "State-specific clauses" wording (milestone audit 2026-12-29)
- [x] Doubled unit label in the application notification; needs a migration (milestone audit 2026-12-29)
- [x] Show sign-up steps and landing page exits on the admin campaign page, before the ad after January 4 (milestone audit 2026-12-29)
- [x] Stop CI leaving photos and activity rows in production (2026-12-30: a deleted property photo's file is now queued for storage-cleanup, which also fixes the app; the database tests delete their own activity)
- [x] Clear the test photos, profile pictures and activity rows already in production (2026-12-30: 1,765 photos, 148 pictures, 81,475 rows)
- [x] Refuse to delete a property or unit while its lease is active or out for signature, as deleting a tenant does: its charges, late alerts and reminders go on while the rent roll hides it (audit 2026-12-30)
- [x] Refresh the rent roll, units, analytics and reports after a lease import (audit 2026-12-30)
- [x] Leave the units of a deleted property out of the plan's unit limit (audit 2026-12-30)
- [x] The RLS test for logged errors should delete the 10 rows it writes on each run (audit 2026-12-30)
- [x] Delete a deleted property's photos after 30 days, and stop bulk edit offering "Inactive", which is a delete with no undo (2026-12-30)
- [x] Bring the 12 deployed functions up to date with shared code (deployed 2026-12-30)

**At milestone close**
- [x] Milestone audit (2026-12-29, `.planning/v10.0-MILESTONE-AUDIT.md`): gaps found, listed above
- [x] Audit every requirement's status in REQUIREMENTS.md (2026-12-28: 116 of 120 complete after the small fixes above; the four open ones are listed there)

## Progress

**Execution Order:**
Phases execute in this order: 52 → 53 → 54 → 55 → 56 → 65 → 66 → 66.1 → 66.2 → 66.3 → 66.3.1 → 66.4 → 66.5 → 66.5.1 → 66.8 → 66.6 → 66.7 → 67 → 69 → 69.1 → 70 → 71 → 72 → 73 → 74. Each phase branches only after the previous phase's PR is merged to main. Phase 66.8 runs before 66.6 and 66.7 (owner, 2026-12-23); the rest is plain ascending order — Phase 65 was split out of Phase 56 on 2026-07-26 and briefly sat out of sequence, which the 2026-08-04 renumber of 57-64 → 66-73 resolved. The decimal phases 66.1 and 66.2 were inserted as urgent work; GSD sorts decimals numerically, so ascending order is otherwise execution order.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 52 | 8/8 | Complete    | 2026-07-21 |
| 53 | 4/4 | Complete    | 2026-07-23 |
| 54 | 7/7 | Complete   | 2026-07-24 |
| 55 | 8/8 | Complete   | 2026-07-25 |
| 56 | 8/8 | Complete   | 2026-07-31 |
| 65 | 3/3 | Complete    | 2026-08-04 |
| 66 | 17/17 | Complete | 2026-08-15 |
| 66.1 | 5/5 | Complete | 2026-08-22 |
| 66.2 | 39/39 | Complete | 2026-11-09 |
| 66.3 | 12/12 | Complete | 2026-12-01 |
| 66.3.1 | 13/13 | Complete | 2026-12-03 |
| 66.4 | 22/22 | Complete | 2026-12-12 |
| 66.5 | 26/26 | Complete | 2026-12-20 |
| 66.5.1 | no plans | Complete | 2026-12-22 |
| 66.6 | 4/4 | Complete | 2026-12-25 |
| 66.7 | 4/4 | Complete | 2026-12-26 |
| 66.8 | 7/7 | Complete | 2026-12-25 |
| 67 | built directly | Complete | 2026-12-26 |
| 68 | none | Shelved, moved out of v10.0 | 2026-12-29 |
| 69 | 2/2 | Complete | 2026-12-27 |
| 69.1 | 2/2 | Complete, one follow-up open | 2026-12-28 |
| 70 | built directly | Complete | 2026-12-26 |
| 71 | 1/1 | Complete | 2026-12-28 |
| 72 | 1/1 | Complete | 2026-12-28 |
| 73 | 1/1 | Complete | 2026-12-28 |
| 74 | 1/1 | Complete | 2026-12-28 |

## Execution Disciplines (binding, phases 52-65)

1. **Strictly sequential** — each phase branches (`gsd/phase-{N}-{slug}`) only after the previous phase's PR is MERGED to main. Never stack phase branches. Many phases share surfaces (Settings, notification write-path, Resend rail, reporting export, money boundary) so a stacked branch could silently overwrite a prior fix.
2. **Perfect-PR gate per phase** — merge only after two consecutive zero-finding deep review cycles on the frozen final state (a mid-streak edit resets the streak). Deep review = architectural + design-token + a11y.
3. **Positioning invariants are load-bearing** — every phase must respect: tenants/applicants NEVER get accounts, NO rent-payment facilitation (ledger is record-keeping only), NO screening, no service worker with a fetch handler, no fabricated data, zero new npm runtime dependencies. A PR that violates any invariant fails review regardless of feature completeness.
4. **Money boundary discipline** — Phases 55 and 61 touch integer money columns (`leases.rent_amount`, `expenses.amount`) against the `numeric(10,2)`-dollars convention. Convert exactly once at a typed mapper boundary with cent-exact allocation property tests — the v8.0 100× bug class must not recur.
5. **Pre-flip gates before enabling delivery/enforcement** — REMIND-04 (backlog dry-run before reminder sends), METER-04 (over-quota grandfather report before upload enforcement), HONEST-03 (owner decision before support-copy direction).
6. **Owner-run deployment residuals** — every phase introducing an edge function deploys via `bun scripts/deploy-edge-functions.ts` (CLI-401 workaround); every phase applying a migration via MCP reconciles the repo filename to the prod-assigned timestamp via `list_migrations`, then regenerates `src/types/supabase.ts`.

---
*Roadmap created 2026-07-19 for milestone v10.0. Phase numbers continue from v9.0 (ended Phase 51). 58 v10 requirements mapped across 14 phases (52-65) — 100% coverage, no orphans, no double-mapping. Note: the REQUIREMENTS.md coverage note previously read "46 total"; the enumerated REQ-IDs actually total 58 (all 16 categories counted), corrected during roadmap creation.*

*Revised 2026-07-26 (user scope correction): Phase 56 split into **Phase 56 Reporting Hub** (RPTHUB-01..04) and **Phase 65 Documents Landing** (DOCS-01), taking the milestone from 13 to 14 phases.*

*Revised 2026-08-04: the eight unstarted phases were renumbered 57-64 → 66-73 so numeric order matches execution order. Numbers only — every goal, requirement mapping and success criterion is unchanged, and no shipped phase was touched.*

*Revised 2026-07-30 (user scope correction — FULL SEPARATION): **no** analytics is absorbed by the hub. `/reports` holds statements + exports with zero charts; `/analytics/financial` stays live; `/reports/analytics` is deleted and 308s into `/analytics/overview`. Supersedes the 2026-07-26 "only `/analytics/financial` moves" position, which the user was shown as the recommended option and rejected. The Phase 56/65 split is unchanged.*

*Revised 2026-12-22 (owner: put all open work in the milestone so nothing is lost): Phase 66.5 closed; Phases 66.5.1, 66.8 and 74 and the "Dated and Owner Items" list added. No existing phase was renumbered.*
