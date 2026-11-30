# InstalEase — Master Product & Engineering Roadmap

- **Planning baseline:** 26 November 2026
- **Plan revision:** 1.1 — cross-document consistency and delivery-safety review, 26 November 2026
- **Status:** Proposed; implementation and business decisions require approval
- **Product:** Pakistan-first, multi-tenant retail installment management
- **Priority:** Security → accurate money → complete workflows → usable design → scale

> **Product scope companion:** [PRODUCT_BLUEPRINT_2026.md](./PRODUCT_BLUEPRINT_2026.md) — modules, credit/risk scoring, collections, region packs (Pakistan → US → international), premium tiers, and OKLCH design system. It does not override any gate in this roadmap.
>
> This is the single execution roadmap for future work. It consolidates the older review and enhancement plans without deleting them. Their “complete” and “production-ready” labels are historical claims, not release evidence. Nothing in this roadmap certifies the current application as secure, compliant, or production-ready.

**How to use the two plans:** this roadmap owns priorities, dependencies and release authorization; the blueprint owns candidate features and design direction. A blueprint price, package, tool choice or phase is not approved for delivery merely because it appears in a table. Keep recorded product approvals, but track legal, provider, dependency and security approvals separately.

## 1. Executive direction

Build a trustworthy installment operating system for shop owners, staff, customers, and platform operators. A user should understand what they owe, what happens next, and which actions they are authorized to take.

“Professional in 2026” means transparent pricing, accessible mobile workflows, tested tenant isolation, reconciled payments, dependable recovery, and maintainable software—not extra animation libraries or unverified AI features.

**Initial launch boundary**

- Retail goods: mobile phones, electronics, appliances, furniture, general/mixed retail.
- PKR, Pakistan phone/CNIC formats, English and Urdu, and Asia/Karachi business dates.
- Start with a small set of reviewed installment templates and verified cash/bank-transfer recording.
- Turn on each digital gateway only after partner-specific sandbox and reconciliation acceptance.
- Design extension points for other countries and industries; do not promise every use case at launch.
- Lending, leasing, real estate, vehicles, and regulated financing are separate future products requiring legal and operational review.
- Pilot scope is the release slice in section 12.2. Paid tiers must not advertise unfinished modules as available.

**Scope of this review:** repository documentation and selected authentication, onboarding, contracts, calculations, payments, customer portal, schema, storage, and test/CI files. No production database, customer information, payment credentials, or deployed infrastructure was inspected.

## 2. Evidence-based baseline

### 2.1 Existing foundation to retain

- Next.js 16.0.3, React 19.2.0, TypeScript, Tailwind 4, Radix-based UI.
- Supabase authentication/database/storage, TanStack Query, and Zustand.
- Customer and guarantor forms, contract application form, monthly financial calculator.
- Shop onboarding with business-type and SaaS subscription selection.
- Six named roles, customer portal, super-admin pages, payment and reminder endpoints.
- Jest, Playwright, Artillery, Sentry, and a CI workflow exist.

These are implementation assets, not proof that the end-to-end workflows work.

### 2.2 Original findings that change the previous plans

These preserve the pre-implementation baseline. Current implementation status and verification are in section 15.3; a finding is not closed merely because its source was edited.

| ID | Priority | Repository evidence | Required outcome |
|---|---|---|---|
| F01 | P0 | `src/proxy.ts`: `publicRoutes` includes `/`, and all routes use `pathname.startsWith(route)` | Match `/` exactly and other routes on explicit boundaries; deny protected pages server-side; add regression tests |
| F02 | P0 | `001_initial_schema.sql` and `COMPLETE_SCHEMA_V2.sql`: self-update policies check user identity but do not themselves protect `role` or `shop_id` columns | Prevent privilege/tenant changes using grants and trusted mutations; prove with direct database tests |
| F03 | P0 | `001_initial_schema.sql`: role-accepting profile RPC granted to `anon`; `003_setup_admin.sql`: elevated admin-setup RPC granted to `authenticated` | Inspect actual deployed functions/grants; revoke unsafe paths and use controlled operator-only provisioning |
| F04 | P0 | V2 profile RPC takes an arbitrary user ID and is granted to anonymous callers; signup still supplies the older `p_role` parameter | Establish one safe signup/profile contract; enforce caller ownership and test both new and existing databases |
| F05 | P0 | Schema alternatives use tenant-level `FOR ALL` policies on financial/customer tables | Replace broad tenant membership with operation-specific capability rules and customer ownership |
| F06 | P0 | JazzCash initiation returns `params` containing `pp_Password`; integration is sandbox-oriented | Verify the actual partner protocol; never expose reusable merchant secrets; approve a safe hosted/server-side flow |
| F07 | P0 | JazzCash/EasyPaisa callbacks look up partial contract IDs and insert payments; JazzCash can redirect to success after persistence fails | Persist full-ID payment intents, verify amounts/status/signatures, deduplicate, and reconcile atomically before reporting success |
| F08 | P0 | Raast endpoint has an example bank URL/BIC and inserts into `payments` on initiation | Disable as a live option until a real bank contract exists; initiation is not settlement |
| F09 | P0 | `api/reminders/send/route.ts`: no explicit caller authentication/role check; delivery loops lack durable deduplication | Authenticate scheduled/operator invocation, enforce consent and tenant scope, use retry-safe delivery |
| F10 | P0 | `000_drop_all.sql`, destructive V2 reset, duplicate `003` files, and competing profile triggers coexist in migrations | Establish a reviewed non-destructive migration chain; never run the folder wholesale against production |
| F11 | P1 | `ContractApplicationForm.tsx` writes/reads `monthly_installment`, absent from its validation type; subscription side effects are initialized through `useState` | Align form/schema/domain types; deterministic preview and lifecycle handling; test stale previews and optional selections |
| F12 | P1 | Calculator uses JavaScript floating-point money and `Date.setMonth`; schema accepts months/interest, not explicit financing/frequency types | Versioned calculation engine with exact rounding, date policy, and template selection |
| F13 | P1 | Customer portal assumes `users.user_id === customers.customer_id` and filters shop contracts in the browser | Explicit verified customer/account linkage; retrieve only authorized records from the server/database |
| F14 | P1 | Shop onboarding uploads slips with `getPublicUrl`, determines price client-side with a fallback, and makes separate application/slip inserts | Private documents; server-priced quote; atomic/idempotent onboarding; recoverable review workflow |
| F15 | P1 | Storage source imports `cloudinary`, `@aws-sdk/client-s3`, and `@aws-sdk/s3-request-presigner`, absent from direct dependencies | Decide whether to retain these providers; get approval before adding packages; do not mask missing modules |
| F16 | P1 | E2E customer tests have no login setup and conditional assertions; calculator interest test expects 30,000 for a zero-charge example | Repair test intent and add exact financial/security acceptance tests; green output alone is insufficient |
| F17 | P1 | CI uses Node 18; workflow is under `instalease/.github/workflows`, not the repository-root discovery directory | Select a supported runtime and move/configure CI at repository root in a separately approved scope |
| F18 | P2 | README badges/version/prerequisites conflict with `package.json`; older plans promote several animation/storage tools | One factual setup guide, one roadmap, no speculative “latest version,” free-tier, or compliance claims |
| F19 | P0 | Production lockfile audit on 26 November 2026 reports 42 vulnerable package entries, including 2 critical and 17 high | Triage reachability, approve controlled dependency updates, regenerate/retest the lockfile, and clear launch-relevant advisories before exposing the app |
| F20 | P1 | Local lint fails; Jest discovers Playwright/scratch files; `npm run build` stops in its TypeScript prebuild check | Repair the baseline without weakening rules: separate runtime/test configurations, correct incompatible APIs/types and defects, and require passing checks before feature implementation |

**Important:** SQL risks are findings in checked-in scripts. Which scripts and grants are active in a hosted database remains unverified. Do not run security probes, reset scripts, or remote migrations without authorization.

### 2.3 Local verification record

See section 15 for the dependency-install and validation results from this review. Failing baseline checks are backlog items, not newly introduced implementation changes.

## 3. Users, permissions, and workspace selection

### 3.1 Recommended capability model

Retain existing role names during the first migration. Define capabilities centrally; do not treat roles as a simple “higher role sees everything” hierarchy.

| Persona | Primary workspace | Allowed work | Important restriction |
|---|---|---|---|
| `super_admin` | Platform operations | Shop approvals, platform billing, configuration, incident handling | Sensitive customer access only through audited, justified support access |
| `shop_owner` | Shop workspace | Team, business settings, approved financial operations, reports | Tenant/branch scoped; cannot change platform permissions |
| `admin` | Shop administration | Delegated operations and staff management | Explicitly tenant-scoped; remove historical platform-admin ambiguity |
| `credit_manager` | Review queue | Verify applications, affordability, approval/rejection | No self-approval of own application or unrestricted cash reversal |
| `sales_rep` | Sales workspace | Customer intake, product selection, draft quote/application | Cannot approve own credit or edit posted balances |
| Customer | Customer portal | Own statements, due dates, permitted payments, disputes, consent | No shop-wide data queries or privilege selection |
| Cashier/collector — proposed capability set | Collections | Assigned collections, recording, receipt issuance, cash close | No credit approval or unilateral refund/write-off |
| Accountant/auditor — proposed capability set | Finance | Reconciliation and controlled exports; audit read access | Read-only by default; restricted personal data |
| Guarantor — optional later portal | Guarantee view | Consented guarantee obligations and relevant notices | No full customer history or unrelated contracts |

New roles are proposals, not existing functionality. Prefer capability assignment before expanding database role enums.

### 3.2 “User type” selection must not grant permissions

- Public onboarding offers **Open a shop**, **Access my installments**, or **Join an invited team**.
- Shop registration grants applicant status, never shop-owner/admin access by a client-selected value.
- Team members use expiring, single-use invitations with role and tenant determined by an authorized inviter.
- Customer access requires a verified claim/invitation linked to the shop's customer record. Never link solely by name or a user-entered CNIC.
- A person may have more than one shop membership and separate customer relationships.
- Workspace switcher displays the current shop/branch and allowed role; switching rechecks membership and clears tenant-sensitive caches.
- Missing profile, suspended account, and expired invitation each have clear recovery screens.
- Require MFA for privileged operators and step-up verification for role changes, bank details, refunds, and sensitive exports.

**Acceptance:** changing request payloads, local storage, route URLs, or onboarding selections never changes privileges; users from Shop A cannot read/write Shop B data.

## 4. Define “type selection” as separate product decisions

Do not overload one dropdown with unrelated meanings.

| Selection | Examples | Controls | Does not control |
|---|---|---|---|
| User journey | Open shop / customer / invited staff | Onboarding and navigation | Granted role |
| Business type | Mobile, electronics, appliances, furniture, mixed, other | Relevant product fields and starter templates | Financial/legal authorization |
| Product category | Phone, refrigerator, furniture set | Inventory attributes and warranty fields | Customer credit decision |
| Financing method | Zero-charge, fixed markup, flat annual, reducing balance | Calculation and disclosure rules | Payment channel |
| Repayment frequency | Weekly, every 14 days, twice monthly, monthly | Schedule dates and count | Financing method |
| Collection method | Cash, verified bank transfer, enabled gateway | Collection and reconciliation flow | Amount owed |
| SaaS subscription | Basic, Professional, Enterprise | Shop entitlements and platform invoice | Customer installment pricing |
| Contract lifecycle | Draft, submitted, approved, active, settled | Permitted actions and audit history | Arbitrary user-editable status |

### 4.1 Business-type configuration

- **Mobile:** brand/model, variant, serial/IMEI, condition, warranty, unit-level stock.
- **Electronics/appliances:** model, serial, warranty, delivery/installation, service notes.
- **Furniture:** variants, dimensions/material, delivery, assembly, configurable items.
- **General/mixed retail:** multi-item baskets, SKU, quantity, stock reservation.
- **Other:** category label and approved custom metadata, without a new financial calculation path.
- Business type is editable through settings with an impact preview; existing signed contracts remain unchanged.
- Provide sensible templates; allow owner-approved overrides with audit history.

### 4.2 Selection-control behavior

- Short choices: labeled radio cards with explanation and example.
- Large customer/product lists: server-paginated searchable selection with permission-aware results.
- Show loading, no results, unavailable, error/retry, and disabled-with-reason states.
- Changing customer clears an incompatible guarantor; changing product/type reprices the quote and marks old consent stale.
- Show only enabled, approved plan types; never silently substitute a default plan or price.
- Resolve available options as the intersection of region/legal approval, tenant entitlement, role capability, business policy, template validity and provider availability. A subscription cannot enable an unlawful or unsupported plan.
- Revalidate the same combination server-side on quote, submit and activation; fail with a recoverable explanation if a template expires or a provider is disabled mid-flow.
- Keep technical IDs stable and separate from translated display labels.
- Verify keyboard operation, announced labels/errors, focus return, and mobile usability.
- Optional “None” selections must use component-compatible sentinel/clear behavior, not an invalid option.

## 5. Installment product specification

### 5.1 Financing types and rollout

| Type | Customer-facing explanation | Rollout |
|---|---|---|
| Zero-charge installments | Financed price is split into payments; disclose any separate fee | First release |
| Fixed total markup | A declared fixed profit/charge is added once | First release after terms review |
| Flat-rate financing | Charge is calculated against original financed principal for a specified term | Later, only with approved formula and disclosure |
| Reducing-balance financing | Periodic charge is based on outstanding principal | Later, with explicit rate basis and amortization tests |
| Custom approved schedule | Unequal payments, seasonal or balloon amounts | Later, privileged template only |
| Islamic financing workflow | Distinct approved asset/contract process, not a relabeled interest toggle | Deferred pending qualified legal/Sharia review |

Monthly, weekly, and every-14-days schedules are independent of financing type. Twice-monthly is not the same as every 14 days. Do not convert an annual rate by an arbitrary divisor without an approved convention.

### 5.2 Guided contract wizard

1. **Customer:** search/add, verified contact, consent, duplicate warning.
2. **Products:** one/many items, quantity, serial/IMEI, price, discount, taxes, delivery.
3. **Plan type:** allowed template, plain-language explanation, comparison of total cost.
4. **Terms:** down payment, count/frequency, first due date, grace/late-fee policy, settlement terms.
5. **Guarantors/documents:** policy-based requirements, guarantee limits and consent.
6. **Review:** full schedule, cash price, financed principal, all charges, total payable, responsibilities.
7. **Submit/approve:** authorization and maker-checker rules; reasons for rejection or requested changes.
8. **Sign/activate:** immutable approved terms, signature/consent evidence, delivery confirmation where required.

Drafts may be saved and resumed securely. The server recalculates before submit/sign/activate; a modified quote requires renewed customer review.

### 5.3 Calculation contract

- Store currency and money in integer minor units or exact database numeric values. Choose one canonical wire format; never use binary floating point as the accounting source of truth.
- Persist `calculation_version`, template version, input snapshot, rate basis, rounding mode, and schedule version.
- Distinguish cash price, discounts, tax, financed fees, upfront fees, down payment, principal, charge, and total payable.
- Validate all values server-side: finite numbers, limits, down payment bounds, count bounds, valid first due date.
- Reject impossible terms and negative-amortization schedules unless a separately reviewed product explicitly allows them.
- If down payment covers the full price, complete a cash-sale flow rather than creating a zero-principal installment contract.
- Reconcile rounding in an explicitly identified final installment; no hidden residual balance.
- Rates and fees have tenant-owned limits; operators cannot override caps by editing the browser.
- Never interpret missing income as proof of affordability; show “not assessed” and require the relevant review policy.
- Affordability estimates consider declared existing obligations and are decision support, not guaranteed eligibility.

**Golden examples**

| Case | Inputs | Expected result |
|---|---|---|
| Zero-charge | PKR 120,000 cash price, 30,000 down, 12 monthly installments | Principal 90,000; twelve payments of 7,500; total payable 120,000 |
| Fixed markup | Same price/down; fixed financed charge 9,000 | Scheduled balance 99,000; twelve payments of 8,250; total payable including down payment 129,000 |
| Rounding | PKR 10,000 financed, zero charge, 3 payments | 3,333.33 + 3,333.33 + 3,333.34 = 10,000.00 |
| Existing test correction | Price 150,000, down 30,000, total payable 150,000 | Total charge is zero, not the 30,000 asserted by the current test |

Add independently checked golden cases for each approved interest method, not just “greater than zero” assertions.

### 5.4 Date and schedule rules

- Model due dates as business-calendar dates; event timestamps are UTC.
- Default tenant timezone to Asia/Karachi, but persist it rather than assuming server timezone.
- First due date is explicit. The existing generator adds a month to its `startDate`; eliminate that ambiguity.
- Approve one end-of-month policy: e.g., 31 January → 28/29 February → 31 March when anchored to month-end.
- Weekly = 7 days, every-14-days = 14 days; twice-monthly uses named calendar dates.
- Document leap years, weekends/public holidays, grace periods, backdated entries, and collection cutoffs.
- A signed schedule is immutable. Rescheduling creates an approved new version with reason, old/new comparison, and customer consent.

### 5.5 Contract state machine

Proposed lifecycle:

`draft → submitted → under_review → approved → awaiting_signature → active → settled`

Branches: `needs_changes`, `rejected`, `expired`, `cancelled`; separately governed `restructured`, `defaulted`, and `written_off`.

- Transition rules are server-enforced and auditable; generic client status updates are not sufficient.
- Separate commercial contract state from payment/delinquency state.
- Activation creates schedule obligations and any stock reservation/release atomically.
- Posted financial history is corrected with compensating entries, not deletion.
- Returns, exchanges, cancellation after delivery, refunds, and write-offs have distinct approval/accounting paths.

## 6. Money movement, accounting, and reconciliation

### 6.1 Separate records that currently risk being conflated

1. **Quote:** temporary proposed contract pricing.
2. **Contract/schedule:** accepted obligations.
3. **Payment intent/attempt:** collection request, not received money.
4. **Provider event:** verified external notification, deduplicated by provider/event ID.
5. **Posted payment:** confirmed receipt of funds.
6. **Allocation:** how a payment pays installments, fees, or approved customer credit.
7. **Ledger journal:** balanced, immutable financial postings.
8. **Settlement/reconciliation:** provider/bank/cash comparison with the ledger.

Keep shop-to-platform SaaS billing separate from customer-to-shop installment collections.

### 6.2 Posting invariants

- Each posted amount has currency, tenant, full contract ID, source, actor/event, and idempotency key.
- Unique provider references and database constraints prevent duplicate posting.
- A single database transaction validates authorization, locks affected obligations, posts money, allocates it, updates derived balances, and writes an outbox event.
- Journal debits equal credits per currency; accounting mappings require finance-owner approval.
- Partial payment reduces the true outstanding amount; dashboards cannot sum full installment amounts after a partial receipt.
- Approve an explicit allocation order and disclose it; do not silently choose fee-first or oldest-first.
- Overpayment becomes approved customer credit or refund, never a negative outstanding balance.
- Reversal/refund references the original transaction and requires authority; historical receipts are marked reversed.
- Distinguish refund requested, provider pending, confirmed and failed; model chargebacks/returned transfers separately. Funds becoming available and a customer receipt being confirmed may occur at different times.
- Final settlement closes only after remaining principal/charges/fees and unapplied credit reconcile.
- Duplicate clicks, concurrent collectors, timeouts, and repeated webhooks cannot produce extra money or receipts.

### 6.3 Collection channels

| Channel | Minimum release evidence |
|---|---|
| Cash | Numbered receipt, collector assignment, cash drawer/day-close, independent discrepancy review |
| Bank transfer/manual | Private evidence, bank reference matching, maker-checker verification; uploading a slip does not mark paid |
| JazzCash | Actual merchant specification, secret handling review, valid signatures, amount/currency verification, idempotent sandbox settlement |
| EasyPaisa | Same safeguards plus verified provider status/reference mapping |
| Raast | Actual partner bank/API agreement, approved endpoint and request schema, settlement confirmation and reconciliation |

Use allowlisted application callback destinations. Separate browser return pages from trusted provider webhooks; a redirect or query-string “success” is never payment evidence.

**Funds-flow decision before any gateway:** document who is merchant of record, whose account receives customer money, who can refund it, and who reconciles fees/settlements. Default to approved direct settlement to the shop; platform custody, pooled customer funds or onward payouts are not authorized by a generic gateway integration.

**Uncertain outcomes:** a timeout means “confirmation unavailable,” not “payment failed.” Query status using the original intent/idempotency reference before retrying; never generate a new collection reference automatically. A fee, refund or late provider event cannot silently change a signed contract.

Provide payment pending/confirmed/failed/cancelled screens and a support reference. The callbacks currently target `/payments/success` and `/payments/failed`, which are absent from the inspected app route tree.

## 7. Complete experience for each user

### Shop owner and administrator

- Setup checklist: business type, timezone, branding, staff, products, approved plan templates, collection methods, opening balances.
- Daily dashboard: due today, overdue aging, collected/confirmed vs pending money, approval queue, reconciliation exceptions.
- Customer 360: contacts, contracts, balances, notes with visibility controls, guarantees, documents, disputes, consent timeline.
- Products/inventory: SKU/category, stock reservation, serials, returns/exchanges, warranty/delivery; prevent duplicate unit sale.
- Search, server-side filters/pagination, saved views, controlled imports with dry-run validation and rollback strategy.
- Team invitations, offboarding/session revocation, branch access, capability limits, maker-checker settings.

### Sales and credit staff

- Fast intake without repeated data entry; safe draft recovery.
- Application review queue with missing-document requests and reasoned decisions.
- Explainable affordability checklist; no opaque automatic credit denial.
- Assignment and approvals audit; relevant customer data only.

### Cashier and collector

- Today/overdue/assigned collection lists; masked identity and least data needed.
- Record cash or bank-transfer evidence, instant confirmation state, and traceable receipts.
- Cash handover/day-close and discrepancy workflow.
- Poor-network mode initially permits safe draft notes, not an authoritative offline payment posting.
- Add offline queueing only after encryption, device loss, conflict handling, idempotency, and reconciliation are proven.

### Customer

- Verified onboarding with understandable shop identity and support contact.
- Home screen: next due date/amount, outstanding balance, overdue explanation, and payment status.
- Statement with product, cash price, down payment, charges, receipts, allocations, and settlement quote.
- Permitted pay-now flow, payment-proof tracking, downloadable agreement/receipts.
- Dispute, hardship/reschedule request, contact correction, notification choices, and privacy requests.
- Customers with multiple shop relationships switch relationships without exposing other tenants.
- Printed receipt and assisted in-store service remain available for people without smartphones/email.

### Platform operator

- Review queue for shop applications, payment proof, duplicate businesses, rejection/resubmission.
- Subscription invoice and entitlement administration; no client-authoritative pricing.
- Tenant health, failed jobs, provider outages, delivery budgets, reconciliation exceptions.
- Audited support access, incident response, data export/deletion review, restore drills.

## 8. SaaS subscription and onboarding design

- Existing Basic / Professional / Enterprise labels are a starting point, not validated 2026 pricing.
- Product owner approves currency, tax treatment, billing cadence, trial, quotas, overage, and refund policy.
- Store catalog prices/versions server-side; create a quote with expiry, then verify it when applying.
- Application + evidence linkage + invoice/reference creation must be idempotent and transactionally consistent.
- Implement trial → active → past_due → grace/read_only → suspended → cancelled with explicit policy.
- Enforce entitlements on server/database paths, not just hidden buttons.
- Upgrades/downgrades preview effects; preserve existing financial records when limits shrink.
- Expired SaaS access must not silently delete data or prevent customers from obtaining legally required statements. Decide collection/read-only rights with counsel.
- Define explicit capabilities for grace, servicing-only and suspended states. “Servicing-only” may permit posting to existing contracts; it is not technically read-only. Specify customer statement/support access separately from owner billing access.
- Platform billing screens always say “Shop subscription”; customer screens say “Installment payment.”

## 9. Professional design and inclusion standard

### Design system

- Keep the existing UI foundation; define tokens for color, spacing, typography, radii, elevation, and density.
- Calm, readable finance UI; clear hierarchy and one primary action per screen.
- Consistent navigation, breadcrumbs, shop/branch indicator, role-appropriate menus.
- Shared form, selection, table, empty state, error state, confirmation, and receipt patterns.
- Tabular money alignment, locale-aware PKR/date formatting, print layouts, light/dark contrast.
- Financial changes have review/confirmation; destructive actions state consequences.
- Use lightweight, reduced-motion-aware transitions; no animation dependency solely for decorative effects.

### Accessibility and localization

- Target WCAG 2.2 AA for complete launch journeys, with automated checks and manual keyboard/screen-reader testing.
- Visible focus, semantic headings, associated labels, error summary, live status announcements.
- Avoid color-only statuses, obscured focus, inaccessible CAPTCHA, or blocked password-manager/paste use.
- Prefer 44px touch targets as a product design goal; assess WCAG exceptions/requirements separately.
- English/Urdu language switch, proper RTL layout, bidirectional phone/ID/money rendering.
- Translate errors, agreements, receipts, and notifications—not just menus.
- Assess Urdu PDF font embedding/shaping and text extraction; do not assume the current PDF utility supports it.
- Test narrow/mobile screens, 200% zoom, slow networks, budget Android, tablet and print.
- Show CNIC masked by default; full identity viewing/export is a separate audited capability.

**Usability gate:** representatives of owners, staff, and customers can complete their main tasks without developer guidance. Record task success and confusion; fix repeated problems before visual polish.

## 10. Target technical architecture

Retain a modular Next.js + Supabase application. Do not introduce microservices, a native mobile app, or additional storage providers before measured need.

### 10.1 Responsibility boundaries

- **UI:** collect intent and show previews; never decide final money, permissions, or payment status.
- **Server application layer:** authenticate, authorize capabilities, validate requests, apply domain operations.
- **Domain modules:** contracts, schedule calculation, collections, subscriptions, notifications.
- **Database:** tenant/ownership constraints, RLS/grants, atomic posting, deduplication, immutable history.
- **Integration adapters:** provider-specific payment, messaging, and storage contracts.
- **Jobs/outbox:** durable dispatch, retry, deduplication, failure review, observability.

Candidate future modules: `src/lib/domain/`, `src/lib/server/`, `src/lib/integrations/`, and `supabase/tests/`. Introduce only as needed, not through a wholesale folder rewrite.

### 10.2 Data model evolution

| Area | Proposed additions/changes |
|---|---|
| Identity | Tenant memberships, branch memberships, verified customer-user links, invitations |
| Catalog | Product categories, products, variants, serialized units, stock movements |
| Plans | Versioned installment templates, policies, quotes, calculation versions |
| Contracts | Immutable term snapshots, line items, schedule versions, consent/signature evidence |
| Money | Payment intents/attempts, provider events, payments, allocations, credit/reversal records, balanced journals |
| Billing | Subscription catalog versions, subscriptions, invoices, entitlement usage |
| Operations | Reconciliation runs/items, outbox, jobs, delivery attempts, support/dispute records |
| Privacy | Document metadata/object keys, consent, retention class, access history |

Every tenant-owned reference must remain tenant-consistent. Use composite tenant/reference constraints or equivalent validated database enforcement so a Shop A contract cannot reference a Shop B customer.

Generate database types from the canonical schema. Use schema-derived DTOs and remove `any` from money and authorization paths first.

### 10.3 Query and performance rules

- Customer APIs query owned records, not shop-wide records filtered in the browser.
- Tenant-aware query keys; clear cache on logout/workspace change.
- Server-side pagination/search; bounded exports; aggregate dashboard queries.
- Add indexes based on representative query plans and RLS predicates, not guesses.
- Realtime subscriptions are scoped and cleaned up; disconnect/reconnect cannot leak another workspace.
- No cross-tenant shared caching of sensitive data.
- Service workers must bypass caching of authenticated HTML, React Server Component payloads, identity/document images and signed URLs—not just `/api/*`. Cache only explicitly public assets and a neutral offline shell.
- Lazy-load costly charts/OCR/PDF work when measurements justify it.

### 10.4 Storage and job reliability

- Start with one approved private storage provider unless business requirements justify more.
- Persist object keys and metadata, not permanent public document URLs.
- Authorize each upload/download, short-lived signed GET access, MIME/signature validation, size quotas, malware handling, retention/deletion.
- Audit the current Backblaze signed-download helper: it signs a HEAD request, not a GET download.
- Keep credentials/server SDKs out of browser bundles; choose approved dependencies before implementing.
- Reminder job dedupe key includes tenant, installment, recipient, channel, and reminder window.
- Respect language, opt-in/out, quiet hours, frequency caps, and guarantor consent.
- Delivery status distinguishes queued, provider-accepted, delivered, failed, and suppressed.
- Use bounded retries/dead-letter review; never send a second reminder simply because the first request timed out.
- An offline shell and install prompt do not imply permission to persist customer records or queue payments. Sensitive local storage needs an approved field allowlist, device/key model, expiry, purge and lost-device tests; if safe key handling is unavailable, disable sensitive persistence.
- Before resuming a queued action, reauthenticate, reauthorize the current membership, recheck object/template versions and retain its original idempotency key. Query persistence alone is not a durable financial job system.

## 11. Security, privacy, and operational readiness

- Threat-model account takeover, role escalation, cross-tenant access, forged/replayed payments, staff fraud, upload abuse, and document leakage.
- Use OWASP ASVS 5.0 as a verification reference; select applicable controls and record evidence, not certification claims.
- Unify Supabase SSR cookie/session handling; validate identity using the installed-version-supported approach. The current server helper reads a fixed token cookie while other layers use SSR clients.
- Separate user-scoped clients from a narrowly scoped privileged client; no silent privileged fallback.
- Protect every API/domain operation independently of route navigation.
- Apply request schemas, body size/time limits, safe errors, rate limits, CSRF/origin protection appropriate to cookie-authenticated routes, and callback allowlists.
- Webhooks use provider authentication rather than browser sessions; validate before any privileged operation.
- Harden definer functions, function grants, default privileges, views, and storage policies; test direct API/RPC access.
- Audit events include actor, scope, operation, reason, time, and correlation reference; exclude secrets and unnecessary personal data.
- No payment credentials, full CNICs, raw documents, or sensitive session replays in analytics/error monitoring.
- Establish terms/privacy/contract versions, data retention/legal hold, lawful deletion, export policy, and incident contacts with qualified Pakistan counsel.
- CNIC OCR is transcription assistance, not identity verification; do not imply NADRA integration without an authorized integration.
- No claims of PCI, financial-regulatory, GDPR, or Sharia compliance merely because a provider or checklist exists.
- Define backup coverage for database **and** stored documents, encryption, restore permissions, retention, and drills.
- Proposed recovery targets: RPO ≤ 1 hour, RTO ≤ 4 hours; validate cost/provider capability and approve before promising customers.

## 12. Delivery roadmap and release gates

Estimates are planning ranges, not commitments. Assume two full-stack engineers with part-time product/design and QA, plus security/finance/legal review. A solo developer should substantially re-estimate. Weeks are relative to kickoff, not a promise to finish within calendar 2026.

| Phase | Indicative window | Work and dependencies | Exit evidence |
|---|---|---|---|
| 0 — Establish truth | Weeks 1–2 | Reproducible install and baseline repair; immediate authorized containment/triage of P0 findings; deployed-schema inventory; define launch market/types; consolidate docs | Agreed scope, named owners, dependency-remediation plan, no exposed unapproved money/credit paths or unreviewed reset/migration |
| 1 — Secure foundation | Weeks 3–4 | F01–F05, SSR identity, tenant/customer RLS, safe privileged clients, private documents, CI placement | Anonymous/wrong-role/cross-tenant tests pass; role escalation denied; non-destructive migration rehearsal |
| 2 — Exact installment engine | Weeks 5–7 | Approved zero-charge/fixed-markup templates, money/date rules, server quotes, contract state machine, golden tests | Exact schedule totals and rounding; reviewed disclosures; duplicate activation impossible |
| 3 — Operational pilot | Weeks 8–10 | Guided selections, customer linkage, full contract journey, atomic cash/bank ledger posting and allocations, reconciliation/day-close, maker-checker, essential owner/customer screens | Pilot entry gate in section 12.2 passes; isolated pilot completes intake → approval → activation → collection → settlement/return with matching journals/statements |
| 4 — Payments and automation | Weeks 11–13 | Extend the already-tested posting ledger with one approved gateway, provider reconciliation, consent-aware outbox/reminders and SaaS entitlements | Replay/concurrency/timeout tests pass; signed events match ledger; failed deliveries recover safely |
| 5 — Launch hardening | Weeks 14–16 | Urdu/RTL, accessibility, performance, security review, recovery drill, support/runbooks, pilot fixes | Release checklist approved; measured task success; no unresolved P0 or launch-blocking P1 |
| 6 — Evidence-led expansion | After stable launch | Branches, inventory depth, approved extra schedules/rates, advanced reports, accounting integrations, carefully scoped offline/PWA | Each feature has usage/business evidence, funding, and its own security/financial gate |

Product/design discovery and baseline accessibility work run throughout. Do not postpone all usability until phase 5. Gateways requiring real money are not part of an earlier pilot; pilot cash/bank workflows still require security and financial correctness.

The 16-week outline is a hypothesis for the narrow release slice, not an estimate for the blueprint's entire catalogue. Scorecards, multi-branch operations, deep inventory, persisted offline data and credit-desk operations need separate estimates. Security containment/review can proceed alongside baseline repairs; do not defer an urgent safe mitigation until all unrelated lint errors are fixed.

### 12.1 First implementation backlog

All items began **Not started**. See section 15.3 for implementation progress. Owners below are functions, not assigned individuals.

| Order / ID | Deliverable | Owner | Depends on | Definition of done |
|---|---|---|---|---|
| 1 / BASE-01 | Reproducible Node/npm baseline, direct dependency decisions, and lint/test/type/build repairs | Engineering | None | Clean install and passing checks; separate Node/Deno/Jest/Playwright configurations; fix actual defects rather than suppressing diagnostics; no silent package upgrades |
| 1a / SEC-DEP-01 | Triage and remediate dependency advisories, starting with Next.js/Sentry and high-severity direct packages | Engineering/security | Start alongside BASE-01; upgrade approval before changes | Reviewed compatible versions, committed lockfile, regression tests and re-audit; no blanket force-fix |
| 2 / SEC-01 | Route classification and trusted session verification | Engineering/security | BASE-01 | Root exact match; prefix-boundary tests; protected routes deny anonymous users |
| 3 / DB-01 | Canonical schema/migration and deployed-state inventory | Database/security | Authorized staging access | Backup/rehearsal; no data loss; explicit legacy RPC cleanup |
| 4 / SEC-02 | Capability, RLS/grant, and customer ownership enforcement | Engineering/security | DB-01 | Two-tenant role matrix and escalation tests pass using direct database requests |
| 5 / PRIV-01 | Private documents and safe access | Engineering/security | SEC-02 | Unauthorized download denied; signed access expires; file validation/retention tested |
| 6 / FIN-01 | Approved templates and disclosure specification | Product/finance/legal | Scope decision | Signed-off formulas, charges, dates, settlement/late policies and examples |
| 7 / FIN-02 | Exact calculator, server quote, contract activation | Engineering/QA | FIN-01, SEC-02 | Golden/boundary/property tests; immutable signed terms; atomic activation |
| 8 / UX-01 | Guided user/business/product/plan/frequency selection | Design/engineering | FIN-01, SEC-02 | Accessible controls; valid combinations only; draft/error/recovery tests |
| 9 / PORTAL-01 | Verified customer linkage and scoped portal | Engineering/QA | SEC-02 | Customer sees only explicitly linked contracts across approved relationships |
| 10 / PAY-01 | Atomic cash/bank ledger posting, allocation, receipts, reconciliation/day-close | Engineering/finance | FIN-02 | Balanced journals and matching statements for partial/full/overpay/reversal/concurrent collections; required before any pilot funds are recorded |
| 11 / PAY-02 | Approved first gateway adapter | Engineering/partner | PAY-01 and partner access | Secret-safe requests, verified replay-safe events, settlement reconciliation |
| 12 / OPS-01 | Durable consent-aware reminders | Engineering/operations | SEC-02, PAY-01 | Authenticated scheduler; dedupe/retry/quiet-hours/opt-out tests |
| 13 / BILL-01 | Server-priced shop subscription lifecycle | Engineering/product | SEC-02 | No manipulated prices/entitlements; onboarding retry leaves one application/invoice |
| 14 / QA-01 | Launch evidence and recovery | QA/security/operations | Pilot features | Full acceptance matrix, restore drill, support and incident sign-off |

Use issue-sized changes with linked test evidence. A single broad “redesign everything” pull request is not acceptable.

### 12.2 Minimum release slice and pilot boundaries

| Release slice | Included | Explicitly excluded / later |
|---|---|---|
| Safe staging demonstration | Synthetic customers, one tenant plus a second tenant for isolation tests, monthly zero-charge/fixed-markup examples, reviewed UI | Real identity documents, live money, outbound customer messages |
| Controlled Pakistan pilot | One branch per participating shop; invited staff; verified customer links; approved monthly templates; basic product/serial identification; signed terms; cash/verified bank posting; core statements; dispute/support and cash close | External credit reports, shared defaulter signals, automated denial/escalation, repossession automation, offline collections, live gateway without its separate gate |
| Pakistan general availability | Pilot scope plus measured UX/reliability fixes, reviewed localization/agreements, entitlements and supported integrations whose individual gates pass | A promise to ship every blueprint module, every tier entitlement, or US/international financing |
| Post-launch experiments | Separately approved inventory depth, explainable scorecard, collector tooling, PWA capabilities, credit desk and new markets | Automatic promotion to production because a calendar week or pricing tier mentions a feature |

**Pilot entry:** BASE-01, SEC-01, DB-01, SEC-02, PRIV-01, FIN-01/02, PORTAL-01 and PAY-01 evidence passes; dependency findings relevant to pilot exposure are remediated; signed consent/terms, support contact, restore evidence and daily close procedure are ready. A pilot is not an exception to P0 gates.

**Proposed pilot design:** recruit 3–5 consenting shops and observe at least one complete scheduled payment cycle. This is a planning suggestion, not an approved enrollment or success claim. Use synthetic cases for rare exceptions; never manufacture customer defaults to test recovery.

**Pilot exit:** finance reconciles every pilot collection, QA verifies the acceptance scenarios below, and product reviews support incidents/task success with participant counts. Pause new originations on any unexplained balance discrepancy, data-isolation failure or credible secret exposure; preserve evidence and use the approved incident procedure. Do not automatically reverse or delete financial records.

### 12.3 Traceable acceptance scenarios

Each scenario needs a named owner, environment, fixture/reference, expected result, actual result and evidence link. A screenshot alone does not prove database isolation or financial correctness.

| ID | Scenario / expected result | Backlog gate |
|---|---|---|
| ACC-01 | Anonymous/wrong-role/other-tenant requests cannot view documents, change roles, approve contracts or post money, including direct API/RPC requests | SEC-01/02, PRIV-01 |
| ACC-02 | Changing business type, customer, plan or cadence invalidates incompatible choices; server rejects stale/forbidden combinations without silently repricing | UX-01, FIN-02 |
| ACC-03 | Golden money/calendar cases reconcile exactly; approved terms, signature and final schedule share the same version | FIN-01/02 |
| ACC-04 | Duplicate activation and concurrent cash submissions create one valid operation per idempotency key; reused key with different payload is rejected | FIN-02, PAY-01 |
| ACC-05 | Partial payment, down payment, overpayment, reversal and settlement produce matching customer statements, allocations and balanced journals | PAY-01 |
| ACC-06 | Server commits but response is lost: retry/status lookup returns the existing outcome and receipt, never a second posting | PAY-01/02 |
| ACC-07 | Delivery cancellation, returned goods, dispute and hardship follow approved transitions without deleting history or continuing prohibited reminders | FIN-02, PAY-01, OPS-01 |
| ACC-08 | Customer claim and account recovery do not link a different person's contracts; offboarded staff lose access despite old cache/token state | PORTAL-01, SEC-02 |
| ACC-09 | English/Urdu mobile, keyboard, assistive use and print journeys show the same money/status and a clear next action | UX-01, QA-01 |
| ACC-10 | Upgrade/over-limit/servicing-only/suspension follows the approved capability table without blocking required customer records or corrupting existing contracts | BILL-01 |
| ACC-11 | Restore recovers the approved database/document scope and reconciles events that occurred around the backup cut; replay does not duplicate money | QA-01, PAY-01/02 |
| ACC-12 | Gateway events with invalid identity/signature/amount are rejected; valid repeated/out-of-order events resolve safely; provider settlement mismatches open an exception | PAY-02 |

For an optional feature, “not enabled” is an acceptable scoped release state, not a passing implementation test. Record that distinction in the release manifest.

## 13. Quality strategy and measurable targets

### 13.1 Required test layers

- **Unit:** exact money, invalid/NaN/extreme inputs, all approved plan types, rounding, zero/full down payment, fees, payoff and affordability unknowns.
- **Calendar:** 28/29 February, month-end anchors, first-due-date semantics, weekly/14-day/twice-monthly differences, timezone boundaries.
- **Database:** grants/RLS per operation, anonymous access, role escalation, customer ownership, tenant foreign-key integrity, RPC allow/deny.
- **Integration:** atomic activation/posting, partial allocations, duplicate requests, parallel collectors, returns, reschedules, refund/reversal.
- **Gateway:** valid/invalid signature, altered amount/currency/merchant, replay, event reorder, provider timeout, no-browser-session callbacks, reconciliation failure.
- **E2E:** real seeded non-production accounts for each launch role; no conditional “if button exists” passes; registration/recovery and owner/customer golden journeys.
- **Accessibility/localization:** keyboard/screen reader, RTL, accessible authentication, financial confirmation, print/PDF correctness.
- **Load/recovery:** representative multi-tenant dataset, realistic collection/statement workload, provider outage, job retry, database/document restore.

Separate Jest unit/integration discovery from Playwright E2E files. Fix incorrect expected values rather than changing correct financial logic to satisfy a bad assertion.

### 13.2 Proposed launch targets

Targets below are not measured current performance.

| Area | Proposed target / release rule |
|---|---|
| Security | Zero unresolved exploitable critical/high findings in launch paths; all tenant/privilege deny tests pass |
| Financial correctness | Exact minor-unit reconciliation for every golden journey; zero duplicate posting under replay/concurrency tests |
| Coverage | 100% of defined financial/security invariants tested; ≥90% branch coverage in the core calculation/posting modules, without treating coverage as proof |
| Accessibility | WCAG 2.2 AA evaluation of launch journeys; zero known critical barriers |
| Web performance | Field p75 LCP ≤2.5s, INP ≤200ms, CLS ≤0.1; collect pilot data before claiming compliance |
| API performance | Proposed p95 first-party read ≤500ms on a defined dataset/load/region, excluding provider calls |
| Availability | Proposed 99.9% monthly first-party service objective; instrument and budget before SLA promises |
| Usability | ≥90% completion of core tasks in representative moderated tests; first standard application target ≤5 minutes after onboarding |
| Operations | Every posting/reconciliation failure generates a traceable exception; daily financial close reviewed during pilot |

Before load testing, approve the representative tenant count, customers/contracts per tenant, concurrency, report sizes, and budget. Never run load tests against production without explicit permission.

## 14. Launch checklist, governance, and decisions

### 14.1 Go/no-go checklist

- [ ] Canonical migrations run successfully on fresh and representative upgraded staging databases.
- [ ] No production reset scripts or anonymous/admin escalation paths remain active.
- [ ] Runtime, lockfile, direct dependencies, audit remediation, lint, type-check, unit tests and build are green.
- [ ] Authenticated E2E and direct database permission tests pass for every launch role.
- [ ] Full business lifecycle, partial payment, duplicate callback, refund/return, reschedule, and settlement reconcile.
- [ ] Gateways enabled only with partner acceptance, monitoring and reconciliation.
- [ ] Customer agreement, privacy, late-fee, collections and retention policies reviewed.
- [ ] English/Urdu core journeys, keyboard/screen-reader use, and printed/PDF documents tested.
- [ ] Private documents, privileged access, error redaction, and dependency security reviewed.
- [ ] Backup/restore drill meets approved objectives for data and documents.
- [ ] Support, incident, failed-job, provider-outage and finance-close runbooks exercised.
- [ ] Pilot shops and customer representatives sign off; launch rollback and migration recovery are approved.
- [ ] Release manifest lists enabled regions, template versions, collection channels, capabilities and tier entitlements; unavailable modules/check packages are not advertised or sold.
- [ ] Acceptance scenarios ACC-01–ACC-12 are evidenced for enabled functionality; exclusions and approving owners are recorded.

### 14.2 Decisions needed before implementation

| Decision | Recommended starting position | Accountable owner |
|---|---|---|
| Initial market | Pakistan retail goods, PKR | Product |
| Launch financing | Zero-charge + reviewed fixed markup; others gated | Product/finance/legal |
| Cadence | Monthly first; weekly/every-14-days after calculator/date validation | Product/finance |
| Legal model | Retail deferred-payment sale; do not assume lending authorization | Legal/product |
| Late fees and hardship | Explicit capped approved policy; no automatic default percentage | Legal/finance |
| Approval separation | Maker-checker for credit and bank proof; thresholded refunds/write-offs | Finance/security |
| Payment partner | Verified manual/cash first; one contracted gateway next | Business/finance |
| Storage | One private provider initially; approve alternatives only for a real requirement | Engineering/security |
| Runtime/packages | Supported Node LTS compatible with the tested stack; controlled upgrades | Engineering |
| Subscription pricing | Validate owner willingness-to-pay and operating cost; do not copy old amounts | Product/finance |
| Pilot size/resources | Small, supportable, consenting pilot; establish workload assumptions | Product/operations |
| Localization | English/Urdu for complete core journeys | Product/design |

### 14.3 Change control and risk management

- Weekly product/engineering/QA review; one owner and evidence link per issue.
- Each release records migration impact, compatibility, rollback/recovery, acceptance tests, and support notes.
- Re-estimate after phase 0 and after the pilot; prioritize by customer harm and dependency, not visual appeal.
- Highest delivery risks: unknown deployed schema, unapproved finance/legal rules, payment partner lead time, missing SDKs, insufficient test identities, and underestimated localization.
- Defer native apps, multi-country finance, opaque AI credit scoring, automated collections escalation, and unnecessary multi-cloud storage.
- If adding AI later, keep it opt-in and assistive; never autonomously approve credit, change balances, expose CNICs, or send collection messages.

### 14.4 Documentation consolidation

- This file becomes the only active execution roadmap; keep older plans as historical references.
- README links here and must distinguish verified functionality from proposed work.
- In phase 0, reconcile `SETUP.md`/`ENV_SETUP.md` and deployment guides into an accurate local/staging/production path.
- Retire conflicting migration instructions only after preserving useful history and confirming the real upgrade path.
- Replace unsupported “production-ready,” “free forever,” performance uplift, and “latest version” claims with dated evidence.
- Maintain one operational runbook and one data/security/financial architecture reference; avoid another set of overlapping phase summaries.

### 14.5 Approval, scope and evidence control

- Record each decision with ID, owner, status (`proposed`, `product-approved`, `externally-gated`, `implementation-approved`, `verified`), date, evidence and revisit trigger.
- Keep blueprint decision D2a's recorded product-owner approval for a central credit desk. It does not establish bureau access, downstream-use permission, pricing, analyst access or legal authority.
- Approval of a summary report does not permit use of restricted source data. If provider terms prohibit client-shop use, disable that source/package rather than relabeling its output as a summary.
- Publish only approved price-book versions. Validate net revenue after discounts, tax, payment fees, support/analyst time, messages, fraud/refunds, storage and recovery costs before committing to free allowances or “unlimited” limits.
- Bound prepaid add-on credits: shop-scoped service entitlements only, no cash-out, customer funds or transfers by default. Document expiry, failed-source/refund handling and any legal accounting obligations.
- Expansion readiness is evidence-based, not “GA + 6–9 months”: stable home-market operations, funded local support, signed provider agreements, jurisdiction/legal review, tested currency/date/tax/disclosure rules and an authorized country pilot.
- Roll out money, permission and integration changes behind server-enforced flags. A disabled flag must block direct API calls too. Define pause/rollback behavior without undoing already posted money or irreversibly downgrading a migrated schema.

## 15. Dependency installation and verification log

This table preserves the initial local review. Current checks are recorded separately in section 15.3. Provider credentials and a non-production Supabase environment are required for live integration validation.

| Check | Result |
|---|---|
| Local runtime | Node v26.13.1; npm 11.20.0. This observed environment is not a runtime support recommendation. |
| Existing dependency installation | **Succeeded:** process-scoped `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` followed by `npm ci --no-fund --no-audit --loglevel=error`; 1,567 packages added in 3 minutes. Initial attempts timed out at the transitive Chromium install hook. Browser binaries were deliberately skipped and must be installed separately for E2E tests. Existing manifest/lockfile preserved. |
| `npm run lint` | **Failed:** 32 errors, 18 warnings. Main categories: explicit `any`, unsafe optional-chain non-null assertions, CommonJS/config lint mismatch, unused imports/variables and hook concerns. No automatic rule suppression or source fixes applied. |
| `npm test -- --runInBand` | **Failed:** 5 suites failed; 14 tests passed and 2 failed. Calculator expects incorrect interest; auth loading-state expectation disagrees with the current store; Playwright files are incorrectly discovered by Jest and fail on `TransformStream`; root `test.js` contains no tests. This was not a successful browser E2E run. |
| `npm run build` / prebuild `npm run type-check` | **Blocked before Next.js compilation:** TypeScript errors in test typings/fixtures, Playwright matcher, unsupported Sentry config, reminder `message` scope, optional payment-plan lookups, contract form schema mismatch, missing storage modules/types, PDF private-member access, Zod error options, and Deno functions included in the Node type-check. No production bundle produced. |
| `npm audit --package-lock-only --omit=dev --json` | Exit 1: 42 vulnerable package entries (2 critical, 17 high, 21 moderate, 2 low). Direct flagged packages: `next`, `@sentry/nextjs`, `axios`, `nodemailer`, `zod`. Advisory counts are not proof of exploitability; assess runtime/build-time reachability. No automated fixes applied. |
| `npm audit --package-lock-only --json` | Exit 1: 116 vulnerable package entries across production/development dependency trees (4 critical, 55 high, 55 moderate, 2 low). Assess developer/CI exposure as well as deployed application paths. |
| Hosted schema / authenticated E2E / gateway settlement / restore drills | Not validated; no authorized configured external environment available in this workspace. |

This roadmap alone does not authorize new dependencies, provider accounts, migrations or business-rule changes. Later explicit user approvals and their implementation scope are recorded in section 15.3.

### 15.1 Baseline repair sequence

1. Select the supported Node/npm versions and confirm the same versions locally and in correctly located CI.
2. Isolate Jest discovery from `e2e/` and scratch `test.js`; use distinct Node/Next and Deno type-checking boundaries without abandoning validation of either.
3. Decide approved storage providers/dependencies and test typing strategy. Missing direct modules/types must not be replaced with blanket `any` declarations.
4. Correct Sentry/Zod/Playwright configuration/API compatibility against the chosen installed versions.
5. Repair reminder variable scope, schema/form mismatch, guarded payment lookups, and PDF encapsulation.
6. Reconcile auth test fixtures/initial-state assertions and the incorrect calculator expectation; add regression tests for real defects.
7. Resolve lint errors in small focused changes, then rerun lint, unit tests, type-check and build.
8. Complete dependency security remediation and configure isolated test credentials before authenticated E2E or gateway testing.

The initial review changed documentation only. The subsequent user-authorized implementation starts in section 15.3.

### 15.2 Plan revision 1.1 review

Reviewed `PRODUCT_BLUEPRINT_2026.md` against this roadmap. Corrected pilot/ledger sequencing; separated the minimum release from optional expansion; added type-combination validation, unknown-payment handling, private-page/offline safeguards, scoped pilot entry/exit and traceable acceptance scenarios. Tightened approvals for pricing, credit sources and international rollout. Added import/cutover, scorecard/dispute, collections-conduct and certificate-verification safeguards in the blueprint.

**Documentation validation:** local relative links, table structure, balanced code fences, whitespace, 20 unique finding IDs, 12 acceptance scenarios and preservation of the recorded D2a approval passed. Recomputed the blueprint's original sRGB contrast examples; this does not validate every OKLCH token or rendered component. Section 15's application command results remain the earlier dated baseline; lint/tests/build were not rerun for this documentation-only revision.

### 15.3 Implementation slice 1 — baseline and request authentication

**Authorization:** user requested implementation and explicitly approved the missing storage SDKs and Nodemailer types. No database migration, deployment, live messaging/payment test, runtime installation or broad dependency-security upgrade was performed.

| Work item | Current status / evidence | Still required |
|---|---|---|
| BASE-01 | Node application lint/type/test/build baseline repaired: scoped Jest discovery, typed test fixtures, corrected financial assertion, supported Sentry/Zod configuration, reminder variable scope, PDF encapsulation and missing direct SDKs/types | Supported LTS runtime/CI alignment, clean-install validation on that target, Deno check and remaining warnings |
| SEC-01 / F01 | Exact public-route classification, namespace boundaries, Auth-verified `getUser()`, active-profile/role checks, refresh/deletion cookies retained on redirects/errors, safe login destinations, cookie-based browser/server clients | Hosted sign-in/refresh/email-verification E2E and database authorization gates; this is not proof of RLS safety |
| F09 / OPS-01 | Reminder endpoint now denies anonymous/unauthorized/inactive/unassigned callers and scopes installment queries to the authorized shop; direct-handler tests added | Dedicated scheduled-job authentication, consent, quiet hours, rate limits, durable deduplication/outbox and delivery handling; do not enable unattended sending yet |
| F11 / selection preview | Preview derives from current watched fields; invalid inputs clear it; submission recalculates validated values; removed unvalidated hidden installment field; changing customer clears guarantor; optional None uses a valid selector value | Authoritative server quotes, versioned exact-money engine, approved new financing types and activation transaction |
| Customer upload state | Removed page-global CNIC URL variables in favor of form/customer-scoped state; default mutation retries disabled until operations have idempotency | Private object access, field/storage policies, upload validation and lifecycle tests |
| SEC-DEP-01 | New S3 additions use versions without direct S3 advisories in the final audit; broader package upgrades remain separate | Existing critical/high advisories still block launch |

**Approved direct additions:** `@aws-sdk/client-s3@3.1178.0`, `@aws-sdk/s3-request-presigner@3.1178.0`, `cloudinary@2.11.0`, and development types `@types/nodemailer@7.0.12`. Manifest and npm lockfile updated. Existing framework/auth/validation/mail versions were not intentionally upgraded. The S3 SDK requires Node ≥20; the old Node 18 CI configuration remains unsuitable. Use npm's lockfile for this slice; a single supported package-manager policy still needs agreement.

**Verification on the observed Node 26.13.1 environment**

| Command | Result |
|---|---|
| `npm run lint` | Pass: zero errors, 12 existing warnings; no lint rules disabled |
| `npm run type-check` | Pass; also runs as the build precheck |
| `npm test -- --runInBand` | Pass: 77 tests across 6 suites; includes actual selector/preview interaction, route/cookie/redirect checks and direct reminder-handler authorization |
| `npm run build` | Pass: optimized Next.js build and prerender complete; login search parameters wrapped in Suspense |
| `npm run test:smoke` after build | Pass: 9 localhost checks for four public pages, four protected/suffix-boundary paths and anonymous reminder rejection; synthetic auth configuration, no external accounts or database data |
| `npm run type-check:edge` | Blocked: Deno is not installed. Edge code has a separate strict config/check command rather than being silently treated as Node code |
| Production lockfile audit after final SDK selection | Still 42 vulnerable package entries: 2 critical, 17 high, 21 moderate, 2 low. Flagged direct packages remain Next.js, Sentry, Axios, Nodemailer and Zod; no blanket audit fix applied |

The localhost smoke script binds only to `127.0.0.1`, uses a separate port (default 3179; `SMOKE_TEST_PORT` overrides it), performs anonymous checks and stops its own server. It does not replace authenticated/browser E2E tests.

**Release cautions:** users of the previous local-storage-only auth client may need to sign in again when cookie-based auth is deployed. Existing RLS/profile RPC escalation risks, merchant-secret handling, gateway settlement/idempotency, private documents and the exact ledger remain launch blockers. Passing this slice does not make the app production-ready.

**Next implementation priority:** approve the supported runtime and security-upgrade scope, then inspect the actual authorized staging schema/grants for DB-01/SEC-02 before implementing financial activation/posting. Keep legal/finance decisions and optional blueprint modules gated.

### 15.4 Implementation slice 2 — payment containment (F06–F08)

**Scope:** containment only; no migration, dependency change, provider account or live payment test.

| Finding | Change | Still required (PAY-01/PAY-02) |
|---|---|---|
| All gateways | Server-only `PAYMENT_GATEWAYS_ENABLED` allowlist (empty by default); disabled initiation and callback routes return 503 before any database access | Partner acceptance per gateway before enabling |
| F06 | JazzCash merchant password still signs the request but is never returned to the browser; client `returnUrl` ignored; amounts parsed to exact paisa; contract ID must be a UUID | Verify the actual merchant protocol and an approved hosted/server-side flow |
| F07 | Callbacks verify signatures with constant-time comparison and **post no money**; partial-ID contract lookup removed; provider success shows `/payment-status/pending`, never "paid" | Payment-intent table, privileged reconciliation path, amount/merchant verification, dedupe, ledger posting |
| F08 | Raast no longer inserts into `payments` on initiation; no example default bank URL | Real partner-bank contract and spec |
| Landing pages | `/payment-status/pending` and `/payment-status/failed` added (authenticated, reference shown, no "paid" claim) | Localization; customer-portal entry point |

Tests: `src/__tests__/payment-gateways.test.ts` (disabled gating, secret non-disclosure, forged callback rejection, no posting on verified callback, exact paisa parsing).

### 15.5 Implementation slice 3 — runtime, dependency security and CI (SEC-DEP-01, F17)

**Runtime:** Node 24 LTS (`.nvmrc`, `engines.node: 24.x`). Vercel's default newest runtime is 24.x; 26.x is opt-in, so 24 is the common target for local, CI and production. npm is the single package manager; `yarn.lock` removed.

| Package | Before | After | Reason |
|---|---|---|---|
| `next` | 16.0.3 | 16.4.6 (exact) | Critical advisories |
| `react` / `react-dom` | 19.2.0 | 19.3.1 (exact) | Align with Next.js patch line |
| `@sentry/nextjs` | ^10.26.0 | ^10.78.0 | Critical advisory (same major) |
| `axios` | ^1.13.2 | ^1.21.1 | High advisory |
| `zod` | ^4.1.12 | ^4.6.7 | High advisory |
| `nodemailer` / `@types/nodemailer` | ^7.0.10 / 7.0.12 | ^10.6.2 / 8.0.2 | High advisory (major; only `createTransport`/`sendMail` used) |
| `@types/node` | ^20 | ^24 | Match runtime |
| Transitive | — | `npm audit fix` (no `--force`) | Semver-compatible fixes |

`eslint-config-next` stays at 16.0.3 and `eslint-plugin-react-hooks` is pinned to 7.0.1 through `overrides`. Version 7.1 adds React Compiler rules (`set-state-in-effect`) that flag 11 existing fetch-on-mount effects. Adopt those rules in a dedicated refactor with tests, then remove the override.

**Audit after slice:** production 5 moderate, 0 high/critical (was 42 entries: 2 critical, 17 high), all from `glob`/`minimatch` inside Sentry's build-time bundler plugin; the fix requires Sentry 11. Full tree: 28 entries (2 high: `brace-expansion`, `js-yaml`) in development/load-test tooling such as Artillery.

**CI (F17):** workflow moved from `instalease/.github` (never discovered) to the repository-root `.github/workflows/ci.yml`; `/.github/` added to the sparse checkout. It uses Node from `.nvmrc`, least-privilege `permissions`, concurrency cancellation, current action majors, a critical-level production audit gate, a Deno edge-function type-check job, Chromium-only E2E, and a `vercel pull/build/deploy --prebuilt` production deploy limited to pushes to `main` with a `production` environment.

Still required: Sentry 11 upgrade, Artillery/dev-tool advisories, the React Compiler lint refactor, authenticated E2E fixtures before E2E can gate deploys, and confirming the Vercel project's Node setting is 24.x.

### 15.6 Implementation slice 4 — quote engine, React refactor, Sentry 11, database hardening

| Item | Status / evidence | Still required |
|---|---|---|
| FIN-02 (engine) | `src/lib/domain/installments.ts`: integer paisa, zero-charge and fixed markup, remainder on final installment, explicit first due date, month-end anchoring, weekly/14-day cadence, `installments-v1` version. `POST /api/quotes` (staff only, stateless). Golden §5.3 examples, calendar cases and 500 randomized sum checks; 94% branch coverage | FIN-01 sign-off on formulas, caps and late/settlement policy; wire the contract form and activation transaction to the engine; persist quote snapshots |
| React Compiler rules | eslint-config-next 16.4.6 without overrides. Fetch-in-effect replaced by TanStack Query on 8 pages; derived state in Login, GuarantorForm and settings. Lint: 0 errors, 1 deliberate `<img>` warning | — |
| Dashboard defect | Count cards always showed 0 (`head: true` returns `count`, not rows); fixed, and the stats queries now run in parallel | Server-side aggregate view/RPC when data grows |
| Sentry 11 | Production audit: **0 vulnerabilities**. Client SDK moved to `instrumentation-client.ts`: Turbopack does not load `sentry.client.config.ts`, so browser errors were previously not reported. `onRequestError` added | Confirm events arrive in the Sentry project after deploy |
| F10 | Legacy scripts moved to `supabase/legacy-sql/`, so the CLI can no longer apply `000_drop_all.sql` | Baseline from `supabase db pull` on staging |
| F02–F05, §10.2 | `supabase/migrations/20261130120000_phase1_security_hardening.sql` plus `supabase/tests/phase1_security.test.sql` (42 checks). PGlite run: legacy schema 17/42, after migration **42/42**. Signup no longer calls `create_user_profile` | Staging baseline diff, apply, rerun tests on staging, then production (see `supabase/README.md`) |

Not changed: storage privacy (PRIV-01: payment slips use `getPublicUrl`, CNIC images in Cloudinary), customer portal linkage (PORTAL-01), ledger posting (PAY-01).

## 16. Source register

### Repository material reviewed

- `README.md`, `PROJECT_REVIEW_UPDATE_PLAN.md`, `COMPLETE_PROJECT_REVIEW_2025.md`, `FRONTEND_BACKEND_SYNC_ANALYSIS.md`, `SECURITY_AUDIT.md`.
- `PRODUCT_BLUEPRINT_2026.md` in revision 1.1: product/phase consistency, candidate tiers, credit-source rights, design and PWA/offline proposals.
- `package.json`, `env.example`, `next.config.ts`, `jest.config.js`, `playwright.config.ts`, `.github/workflows/ci.yml`.
- `src/proxy.ts`, `src/lib/supabase/server.ts`, authentication signup profile-RPC usage.
- `src/components/contracts/ContractApplicationForm.tsx`, `src/lib/validations/contract.ts`, `src/lib/utils/calculations.ts`.
- Contract/payment/installment hooks, `src/app/apply-shop/page.tsx`, `src/app/portal/customer/page.tsx`.
- Payment initiation/callback routes, reminder route, storage routing/Cloudinary/Backblaze implementations.
- Initial/V2 schema policy and profile-function sections, admin-setup RPC, migration inventory.
- Calculator unit tests and customer-workflow E2E tests.

### Primary technical references checked on 26 November 2026

1. [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) — accessibility and complete-process evaluation.
2. [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) — security verification framework; site identifies stable ASVS 5.0.0.
3. [Next.js data security](https://nextjs.org/docs/app/guides/data-security) — server-side authorization, data minimization, secure mutations.
4. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) — grants, policies, privileged functions and allow/deny tests.

These references guide the proposed engineering standard; they do not establish local legal compliance or payment-partner compatibility. Recheck version-specific framework documentation and actual merchant integration specifications at implementation time.
