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
- ✅ **v10.0 Claims Integrity + Canonical Feature Expansion** — Phases 52-74 (shipped 2026-12-30)
- 🚧 **v11.0 First Paying Customer** — Phases 75-77 (started 2026-12-30)

Phase numbers continue across milestones. Archived roadmaps and requirements for v1.0 to v10.0 are in `.planning/milestones/`.

## Phases

### v11.0 First Paying Customer (active)

A landlord who signs up sees their own rentals in TenantFlow the same day. Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

| Phase | Name | Requirements | Status |
|-------|------|--------------|--------|
| 75 | One-spreadsheet import | IMPORT-01 to IMPORT-08 | Complete |
| 76 | Bank import that remembers who pays | REMEMBER-01 to REMEMBER-03 | Complete |
| 77 | Receipt photos and split expenses | RECEIPT-01 to RECEIPT-03 | Complete |

**Phase 75 is done when** a landlord's own spreadsheet, with no changes to it, becomes properties, units, tenants and active leases in one confirmed step, and uploading it again adds nothing.
**Phase 76 is done when** a payer confirmed once is suggested for the right lease in the next file.
**Phase 77 is done when** one photographed receipt can be split across two properties and Schedule E shows each part under its own property.

<details>
<summary>✅ v10.0 Claims Integrity + Canonical Feature Expansion (Phases 52-74), shipped 2026-12-30</summary>

- [x] Phase 52: Notification Center, Activity Feed & Channel Honesty (8/8 plans), completed 2026-07-21
- [x] Phase 53: Renewal Reminder Delivery (4/4 plans), completed 2026-07-23
- [x] Phase 54: E-sign & Storage Metering (7/7 plans), completed 2026-07-24
- [x] Phase 55: Rent Ledger (8/8 plans), completed 2026-07-25
- [x] Phase 56: Reporting Hub (8/8 plans), completed 2026-07-31
- [x] Phase 65: Documents Landing (3/3 plans), completed 2026-08-04
- [x] Phase 66: Rental Application Intake (17/17 plans), completed 2026-08-15
- [x] Phase 66.1: Postgres-backed rate limiting with trusted client-IP forwarding (5/5 plans), completed 2026-08-22
- [x] Phase 66.2: Tailwind v4 and shadcn/ui canonical remediation (39/39 plans), completed 2026-11-09
- [x] Phase 66.3: Lease and analytics fixes (12/12 plans), completed 2026-12-01
- [x] Phase 66.3.1: Owner-local dates and unit whitespace (13/13 plans), completed 2026-12-03
- [x] Phase 66.4: Record any expense (22/22 plans), completed 2026-12-12
- [x] Phase 66.5: Rent roll and late-rent alerts (26/26 plans), completed 2026-12-20
- [x] Phase 66.5.1: Campaign follow-ups (built directly), completed 2026-12-22
- [x] Phase 66.6: Security deposit tracking (4/4 plans), completed 2026-12-25
- [x] Phase 66.7: Bank statement CSV import (4/4 plans), completed 2026-12-26
- [x] Phase 66.8: Campaign analytics (7/7 plans), completed 2026-12-25
- [x] Phase 67: Tenant Communication Log (built directly), completed 2026-12-26
- [x] Phase 69: Compliance & Key-Date Tracking (2/2 plans), completed 2026-12-27
- [x] Phase 69.1: Legal and consent (2/2 plans), completed 2026-12-28
- [x] Phase 70: Schedule E Expense Intelligence (built directly), completed 2026-12-26
- [x] Phase 71: Scheduled Owner Digest (1/1 plans), completed 2026-12-28
- [x] Phase 72: Unit Turnover Workflow (1/1 plans), completed 2026-12-28
- [x] Phase 73: Claims Alignment & Marketing Truth (1/1 plans), completed 2026-12-28
- [x] Phase 74: Database hardening (1/1 plans), completed 2026-12-28
- Phase 68: State-Aware Notice Library, shelved by the owner 2026-12-29 (see "Deferred features")

Full detail: [milestones/v10.0-ROADMAP.md](milestones/v10.0-ROADMAP.md)

</details>

## Carried Items

Open when v10.0 closed. Not tied to a milestone. Anything deferred later is added here in the same turn.

**On a date**
- [ ] 2027-01-01, after 8 AM Central: check that each account got exactly one December summary email and one notification
- [ ] After the first ad ends on 2027-01-04: read its results and decide what to change from where visitors stopped
- [ ] First sign-up from the ad: confirm the welcome email arrived and the acceptance of the Terms was saved
- [ ] First real payment or trial: confirm the saved payment row, and StartTrial and Subscribe in Events Manager
- [ ] Around 2027-01-18: schedule the 28 approved Facebook posts and the 16 later videos, then draft posts for newer articles for the owner to review
- [ ] By late May 2027: read the Capterra and G2 ratings for Buildium, AppFolio and RentRedi by hand and update `ratingsCheckedAt` (both sites refuse automated readers; a test fails after that)

**v11.0 audit (2026-12-31), before the milestone closes**
- [x] Fix findings 1 to 12 in [v11.0-MILESTONE-AUDIT.md](v11.0-MILESTONE-AUDIT.md); 1 to 4 can put wrong money or leases in an account

**Owner decisions**
- [ ] A free plan for up to 3 units after the trial (FREE-01, recommended)
- [ ] Supabase sign-in setting: make emailed codes 8 digits instead of 6 (new advisor warning seen 2026-12-31; our emails use links, so nobody types the code)
- [ ] Branch protection: whether admins must pass the required checks too (SECURITY.md documents the current choice)

**Owner tasks**
- [ ] Trademark search for the name and logo
- [ ] Pin a featured post on the Facebook page (asking for reviews waits for customers)
- [ ] Upload one photo per property in the demo account

**Not yet proven live**
- [ ] A receipt photographed with a real phone and split between two properties
- [ ] A signed-in walk of the live app, including `/reports` on a phone, an application sent through a real link, and a refused property delete
- [ ] A browser error in Sentry that shows real source lines
- [ ] A renewal reminder emailed to a real owner

**Small fixes**
- [ ] Re-index the older blog writer's product facts from `src/lib/seo/llms-full-facts.ts` (writes production, ask first; that writer is paused)
- [ ] Decide whether the deposit letter should name an expense that was deleted after the deduction (may be intended)
- [ ] Nine files in `tenant-documents` have no document row: eight from tests, one signed lease from 2026-06-19 (ask before deleting)

## Deferred Features

- **State notice library** (NOTICE-01 to NOTICE-04): the wording needs a lawyer's review, which waits for paying customers (owner, 2026-12-29)
- **Document auto-categorization and key terms** (AIDOC-01, AIDOC-02): needs an owner decision, as it reverses an "Out of Scope" entry in PROJECT.md
- **v7.0 TanStack Form migration**, phases 23 and 24: paused, plan in [milestones/v7.0-ROADMAP.md](milestones/v7.0-ROADMAP.md)

## Standing Rules

1. One phase at a time: branch only after the previous pull request is merged. Never stack phase branches.
2. Tenants and applicants never get accounts, no rent payment, no screening, no service worker with a fetch handler, no made-up data.
3. Money is dollars. Convert once, at a typed mapper.
4. When a phase ships a feature, add its row to `src/config/plan-features.ts` and its sentence to `src/lib/seo/llms-full-facts.ts` in the same pull request.
5. A live database change, function deploy or email needs the owner's yes. After a migration, rename the file to its live version and run `bun run db:types`.

---
*v10.0 closed 2026-12-30.*
