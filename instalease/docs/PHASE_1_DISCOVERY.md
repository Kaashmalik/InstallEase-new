# Phase 1 discovery and implementation record

- **Recorded:** 30 November 2026
- **Status:** Local implementation in progress; external exit gates open
- **Delivery plan:** [30 November 2026](./DELIVERY_PLAN_2026-11-30.md)
- **Roadmap:** [Master roadmap](../MASTER_ROADMAP_2026.md)

## Scope and boundaries

Start with the Pakistan retail-goods journey, PKR, one branch per pilot shop, synthetic staging records, and proposed zero-charge/fixed-markup templates. English/Urdu core journeys remain a pilot requirement. This is inherited planning direction, not legal/formula approval or authorization to enroll shops.

No remote database, production deployment, financial policy, customer messaging, gateway enablement, or dependency installation was authorized by this local implementation slice.

## CI discovery

[Run 46395079252](https://github.com/Kaashmalik/InstallEase-new/actions/runs/46395079252) for `50cda92` completed with `startup_failure`. GitHub reports **zero jobs** and zero check runs. No application test/build failure can be inferred from that result.

The available account has repository write access, but the Actions-permissions API returned HTTP 404. That does not establish whether Actions is disabled or a billing/runner restriction exists. The startup cause is **unresolved**.

Independently confirmed workflow defects/improvements:

- Only Chromium is installed, but the command selected all configured Playwright projects. Select `--project=chromium` in CI; keep the other projects available for separately installed local/browser testing.
- Add manual workflow dispatch for future diagnosis. The production deploy condition remains push-to-`main` only.
- Gate production dependencies at high severity, not only critical; do not weaken test or deployment checks.
- Authenticated E2E still requires isolated seeded accounts and a login fixture; do not skip or soften assertions to obtain a green deployment.

**Administrator follow-up:** inspect the failed-run UI for workflow validation messages and confirm repository Actions policy, runner availability, and account/billing restrictions. Rerun only after the workflow change is reviewed and published. No repository settings were changed here.

## Schema discovery handoff

Prepared [read-only schema inventory](../supabase/inspection/phase1_inventory.sql). It inspects table/column metadata, RLS, grants, function signatures, triggers, foreign keys, and bucket configuration in a read-only transaction. It does not inspect customer records, execute application RPCs, or apply migrations.

An authorized operator must:

1. Identify a separate staging project and record the environment owner; do not supply credentials in chat or commit them.
2. Back up the database and documents before any later migration.
3. Run the inventory with an authorized staging connection and store the output in restricted evidence storage. Review metadata before sharing; do not commit raw exports.
4. Provide a reviewed schema-only export including function definitions and relevant grants, with embedded credentials redacted. The inventory deliberately omits bodies/default expressions because legacy definitions may contain secrets.
5. Confirm migration history, RLS/grants, signup triggers, storage policies, and the actual schema variant.
6. Compare fresh-install and representative-upgrade behavior before proposing canonical migrations or generated application types.

**Not completed:** deployed-schema mapping, live permission testing, fresh-project bootstrap, or approval to apply the current hardening migration.

### Known repository/application contract mismatches

| Area | Checked-in application | Checked-in V2 reference | Required resolution |
|---|---|---|---|
| Contract insert | Supplies price/down/rate/monthly installment/month count | Also requires `financed_amount` and `total_amount` | Confirm deployed generation/default rules; recompute on an authoritative server operation |
| Payment method | Uses `gateway`, including `manual` | Requires `payment_method`, including `bank_transfer` | Approve one DTO/database mapping; test persisted reads and writes |
| Partial payments | Hook status type omits `partial`; balances ignore `amount_paid` | Installments include both | Derive balances from accepted allocations; test partial/full/overpayment. **1 Dec:** display balances now net `amount_paid` in paisa via `src/lib/domain/balances.ts` (portal, customer hook, dashboard); authoritative allocation ledger still required |
| Customer ownership | Assumes auth user ID equals customer ID | Customers are separately generated records | Verified account-to-customer relationships. **1 Dec:** `customer_accounts` links (staff-verified, revocable, legacy matches backfilled for review); portal no longer loads shop-wide contracts |
| Financial retention | Customer delete plus cascading financial references | Cascades can bypass direct-delete intent | Restrict deletion and implement reviewed archival/retention |
| Secret access | Notification settings are read as whole rows | API-key columns share a staff-readable table | Server-only credential storage/access; direct-role regression tests. **1 Dec:** unapplied migration makes keys write-only (column grants + status RPC), page reads explicit columns, 8 direct-role checks added; Vault-style server storage still required |

## Financial-policy decision register

Values in code or earlier plans are not approvals. Keep money activation and unattended late fees gated until the accountable owners record decisions.

| ID | Decision | Proposed direction | Status / accountable function |
|---|---|---|---|
| FIN-01 | Legal model and initial goods | Pakistan retail deferred-payment sale | Awaiting product/legal confirmation |
| FIN-02 | Financing methods, caps and disclosures | Zero-charge and fixed total markup first | Awaiting product/finance/legal approval |
| FIN-03 | Currency and rounding | PKR integer paisa; approved final-payment remainder policy | Awaiting finance approval and invariant tests |
| FIN-04 | Due dates and calendar | Explicit first due date; versioned Asia/Karachi business-date policy | Awaiting finance/product approval |
| FIN-05 | Allocation and down payment | Explicit principal/charge/fee priority; separate confirmed receipts | Awaiting finance approval |
| FIN-06 | Late fees, grace and hardship | No new automatic policy until reviewed; version existing obligations | Awaiting finance/legal approval |
| FIN-07 | Reversals, returns and early settlement | Compensating entries; no destructive financial edits | Awaiting finance/legal approval |
| FIN-08 | Funds flow and reconciliation | Approved cash/verified bank first; gateways disabled | Awaiting finance/provider acceptance |
| FIN-09 | Approval and cash-close controls | Maker-checker and documented limits | Awaiting finance/security approval |

## Local baseline repair

The customer dialog's `onOpenChange` previously always closed it, preventing Add Customer from opening. Respect the requested open state; clear the edit target only on close. Give edit/delete controls accessible names.

Regression scope: opening a create form, closing after success, and dismissing an edit before creating a different/new record. The form/data hooks are mocked, but the real dialog components run; these tests do not establish database or upload correctness.

The local smoke runner also assumed every `Location` header was absolute. Resolve relative redirects against the localhost origin and additionally assert the origin, login path, and original destination. This supports valid HTTP redirects without weakening the authentication boundary checks.

## Verification — 30 November 2026

- New customer-dialog regression tests reproduced the pre-fix defect: three failures.
- Customer-dialog targeted tests: three pass after the fix, using real Radix dialog components.
- Full suite: 113 tests across 10 suites passed on the final rerun.
- Lint: zero errors and one existing settings-image warning on the final rerun.
- Workflow YAML parses with the already installed YAML parser; Chromium selection and the unchanged push-to-main production deploy condition were checked locally.
- Chromium E2E discovery: nine tests listed; this is not an authenticated browser-test execution.
- TypeScript and optimized production build: passed after correcting the new test's Jest matcher type import.
- Local smoke checks: all nine passed against the final build with synthetic anonymous configuration (four public pages, four protected routes, anonymous reminder rejection).
- Observed local runtime: Node 26.13.1. Clean-install validation on the declared Node 24 target remains open; no runtime/dependency installation was performed.
- Schema inventory: static read-only checks passed, but no PostgreSQL execution was performed. Local Docker's version probe returned an engine HTTP 500; `psql` and Deno are not available on PATH.
- Hosted CI startup: unresolved; changes have not been published or rerun.

## Phase 1 exit checklist

- [ ] Setup instructions verified on Node 24 with a clean lockfile install.
- [ ] CI can start and required jobs complete in the authorized test environment.
- [ ] Staging schema/grants/storage inventory and reviewed schema-only export captured.
- [ ] Canonical schema/application contract agreed; fresh-install path specified.
- [ ] Product/finance/legal decision register approved for the intended release slice.
- [ ] Named owners and evidence recorded for the next security/financial implementation issues.
