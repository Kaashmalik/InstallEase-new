# InstalEase delivery plan

- **Recorded:** 30 November 2026
- **Implementation started:** 30 November 2026
- **Status:** Phase 1 in progress; later phases not complete or release-approved
- **Authorization:** Product owner requested saving this delivery sequence and starting implementation.
- **Execution roadmap:** [Master roadmap](../MASTER_ROADMAP_2026.md)
- **Feature proposals:** [Product blueprint](../PRODUCT_BLUEPRINT_2026.md)

This dated delivery record implements the existing roadmap; it does not replace its security, financial, legal, provider, or release gates. Implementation approval does not authorize live migrations, real-money tests, customer messaging, new dependencies, or unapproved financial policies.

## Recommended delivery sequence

Indicative estimates assume **two engineers with part-time QA/security support**. Re-estimate after schema discovery. These are planning ranges, not delivery commitments.

| Phase | Estimate | Deliverables and exit gate |
|---|---|---|
| 1. Establish truth | 1 week | Repair setup documentation, diagnose CI startup failure, map the deployed schema, define launch scope and approved financial policies. |
| 2. Secure the foundation | 2–3 weeks | Canonical migrations/types, RPC authorization, private documents, protected financial history, and two-tenant security tests. |
| 3. Complete the money workflow | 3–4 weeks | Quote → approval → signature → activation → schedule → collection → allocation → receipt → settlement. Prove atomicity and retry safety. |
| 4. Make the product usable | 2–3 weeks | Customer linkage, Customer 360, working payment/report screens, onboarding recovery, team invitations, mobile and Urdu essentials. |
| 5. Controlled pilot | 2–3 weeks | Realistic authenticated E2E, reconciliation/day-close, backup restore, support procedures, and a small consenting-shop pilot. |
| 6. Premium expansion | Separate releases | Start with collections, import tools, inventory, and reconciliation; add forecasting/integrations after reliable usage data exists. |

## Required release tests

Before recording real customer money, demonstrate and retain evidence that:

- [ ] Cross-tenant and wrong-role operations are denied.
- [ ] Deactivated staff cannot use privileged RPCs.
- [ ] Customer archival cannot erase financial history.
- [ ] Duplicate submissions create only one operation.
- [ ] Partial payments, overpayments, reversals, and settlement reconcile exactly.
- [ ] A lost response does not cause duplicate posting.
- [ ] Statements, receipts, schedules, and dashboard balances agree.
- [ ] Database and document recovery has been exercised.

Each result needs an environment, revision, fixture, expected outcome, actual outcome, and evidence link. A passing build does not satisfy these financial/security acceptance tests.

## Product priority

Finish one trustworthy end-to-end retail-installment journey first. Then prioritize **collections, imports, inventory, and reconciliation** as the first premium investment—not more decorative UI or speculative AI.

Security, accurate balances, receipts, essential servicing, customer statements, and data export must not be premium-only. External credit checks, cross-shop signals, investor profit-sharing, and authoritative offline posting remain separately gated.

## Phase 1 implementation tracking

| ID | Work item | Status |
|---|---|---|
| TRUTH-01 | Correct repository/setup paths and distinguish verified capabilities from historical claims | Local guides corrected; clean Node 24 setup remains to verify |
| TRUTH-02 | Inspect the failed GitHub Actions startup and repair independently verified workflow defects | Chromium selection/audit gate corrected; startup cause and hosted rerun unresolved |
| TRUTH-03 | Prepare read-only schema discovery; compare an authorized staging export with application contracts | Inventory prepared; authorized staging schema evidence required |
| TRUTH-04 | Record launch boundary and financial-policy decisions without inventing approvals | Proposed boundary and decision register recorded; owner approvals required |
| UX-BASE-01 | Repair the customer-dialog open/close defect and add regression coverage | Implemented; three targeted regressions, full tests, type/build, lint, and local smoke pass |
| SEC-SECRET-01 | Stop returning notification provider API keys to browser sessions | Server-only `notification_credentials` store + set/status RPCs, page saves via RPC; PGlite 56/56; not applied to any hosted database |
| PORTAL-01 | Replace `customer_id = auth.uid()` portal access with staff-verified links | `customer_accounts` + link/revoke RPCs, portal reads linked records only, staff "Portal access" dialog; PGlite 69/69; not applied to any hosted database |
| PRIV-01 | Private documents with tenant folders and signed URLs | Migration + storage policies, uploads store paths, super-admin slip viewer signs URLs; PGlite 84/84, 7 unit tests; not applied to any hosted database |
| FIN-02-FORM | Contract form, financing plans and catalogue (`installments-v2`) | Seven pricing methods incl. price lists and bank-style reducing balance; advance as amount or %; plan-owned tenures, caps, fees, rounding; product PTA status and one-time charges; guarantor/document/post-dated-cheque checklist; DB re-verification and idempotency; CSV import and assistant export; solar systems (specs, bill-based sizing, meter/occupancy checks, partner-bank plans as quotes only); solar tubewells (pump HP, motor type, VFD, cable); appliance specs and the high-value cheque rule; public animated demo at `/demo`; per-shop solar sizing settings and solar installation tracking (staff page and customer portal). Approval disabled unless `NEXT_PUBLIC_FINANCING_TERMS_APPROVED=true`. Coverage: [financing scenarios](./FINANCING_SCENARIOS.md) |
| FIN-BAL-01 | Net partial payments out of displayed balances | Pure paisa module + 10 unit tests; display aid only, not the PAY-01 ledger |

## Review baseline — 30 November 2026

- Repository-wide inventory: 190 tracked files, including 110 JavaScript/TypeScript files, 41 Markdown documents, and 16 SQL files.
- Unit tests: 110 passed across 9 suites.
- TypeScript and optimized production build passed; lint passed with one warning.
- Measured line coverage: 15.22% overall; quote-engine branch coverage: 94.18%.
- Production dependency audit: zero reported vulnerabilities.
- Full dependency audit: 25 findings, including two high-severity development-tooling findings.
- [Initial GitHub Actions run](https://github.com/Kaashmalik/InstallEase-new/actions/runs/46395079252): `startup_failure`, no check jobs created; cause not established.
- Hosted schema, real provider settlement, authenticated role journeys, and restore procedures were not verified.

## Implementation evidence

Implementation details and unresolved decisions are recorded in [Phase 1 discovery](./PHASE_1_DISCOVERY.md). Update this record with actual command results; do not label a phase complete while its exit gate remains open.

**First local slice, 30 November 2026:** 113 tests across 10 suites passed; type-check and production build passed; lint passed with one existing warning; all nine localhost smoke checks passed. Workflow YAML and documentation links were checked locally. These results were observed on Node 26.13.1, not a clean Node 24 installation. No hosted CI rerun or database validation was performed.

**Second local slice, 1 December 2026:** notification API keys made write-only (`20261201120000` migration, settings page reads explicit columns, simulated "test message sent" buttons replaced with an honest notice) and balances net of partial payments (`src/lib/domain/balances.ts`). Results: 123 tests across 11 suites passed; type-check and production build passed; lint passed with the one existing warning; nine localhost smoke checks passed; PGlite security suite 50/50 after migrations. Node 26.13.1; no hosted database, CI rerun, or dependency change to the manifest (PGlite installed with `--no-save` for the local test only).

**Remaining-blockers slice, 1 December 2026** (product owner chose the recommended option for each): server-only notification credential store (`20261201130000`), verified customer-account links (`20261201140000`, PORTAL-01), private documents with tenant folders and signed URLs (`20261201150000`, PRIV-01), and the engine-based contract form behind the financing-terms flag. PGlite security suite 84/84 after all migrations. None of the migrations has been applied to a hosted database.
