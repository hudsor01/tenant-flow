# Requirements: TenantFlow v11.0 First Paying Customer

**Defined:** 2026-12-30
**Goal:** a landlord who signs up sees their own rentals in TenantFlow the same day, and has a reason to pay before the trial ends.
**Why:** of 13 sign-ups (the owner's own and test accounts left out), 9 confirmed their email, 3 added a property, 1 added a lease and none paid. The counts are small, but the largest drop after confirming is adding the first property.

**Rules every requirement keeps:** tenants and applicants never get accounts; no rent payment; no screening; no made-up data or customer claims; nothing is saved before the owner confirms it.

## v11 Requirements

### One-spreadsheet import (IMPORT)

- [ ] **IMPORT-01**: Owner uploads one CSV or Excel file with a row per unit and gets its properties, units, tenants and leases
- [ ] **IMPORT-02**: The import finds the header row and works out which column is which; the owner can change any of it
- [ ] **IMPORT-03**: It reads a landlord's own sheet: a property named only on its first row, a full address in one cell, "Vacant" as a tenant, a total row, full state names
- [ ] **IMPORT-04**: Before anything is saved, the owner sees what will be added per property, what was left out and why, and whether it fits their plan
- [ ] **IMPORT-05**: One import saves completely or not at all
- [ ] **IMPORT-06**: Uploading the same file again adds nothing twice
- [ ] **IMPORT-07**: A lease takes its property's state, in this import and in the existing lease CSV import (it was always saved as TX)
- [ ] **IMPORT-08**: The import is offered where a new owner starts: first-run setup, the empty dashboard and the empty Properties page

### Bank import that remembers (REMEMBER)

- [ ] **REMEMBER-01**: Confirming a deposit's match teaches the import that payer's name, so their next deposit is suggested for the same lease
- [ ] **REMEMBER-02**: Owner can see and remove what was learned
- [ ] **REMEMBER-03**: A learned name only suggests; the owner still confirms each match

### Receipts (RECEIPT)

- [ ] **RECEIPT-01**: Owner photographs a receipt on their phone and the expense form opens with it attached
- [ ] **RECEIPT-02**: Owner splits one receipt across properties, and the parts add up to the total
- [ ] **RECEIPT-03**: The Schedule E report counts each part under its own property

## Waiting for an owner decision

- **FREE-01**: A free plan for up to 3 units, after the trial. Recommended: Stessa and TurboTenant are free to start and Landlord Studio is free up to 3 units (read 2026-12-30).

## Later, if customers ask

- Separate books for each LLC
- Appliance ages and replacement dates

## Out of Scope

| Feature | Reason |
|---------|--------|
| Rent payment, tenant logins, screening | Permanent product decisions (PROJECT.md) |
| Reading a receipt's amount from the photo | Needs an AI service and its cost; decide after RECEIPT-01 is used |
| A direct bank connection | Paid service; the CSV import covers it |
| Importing payment history | The rent ledger starts from an opening balance |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| IMPORT-01 to IMPORT-08 | Phase 75 | Built and tested locally, not live |
| REMEMBER-01 to REMEMBER-03 | Phase 76 | Pending |
| RECEIPT-01 to RECEIPT-03 | Phase 77 | Pending |

**Coverage:** 14 requirements, 14 mapped to phases, FREE-01 waits for a decision.
