# InstalEase — Product Blueprint 2026 (Pakistan → US → International)

- **Planning baseline:** 26 November 2026
- **Plan revision:** 1.1 — scope, financial-safety and cross-document consistency review
- **Status:** Proposed. Business, legal and pricing items need approval before build.
- **Companion to:** [MASTER_ROADMAP_2026.md](./MASTER_ROADMAP_2026.md). The roadmap sets the **release gates**: security, exact money and tenant isolation. This blueprint sets the **product scope**: modules, business flows, credit/risk, premium features, market expansion and the design system.
- **Rule:** no module in this document skips a roadmap gate. Address P0 security findings and the F20 baseline-repair gate before launch; F01–F20 are finding IDs, not all P0.

**Reading rule:** the catalogue is a product vision, not a list of shipped or commercially available features. The master roadmap §12.2 defines the minimum release; its gates and dependencies override the illustrative phases below. Recorded product approvals remain valid as product direction, but provider, legal, security and package approvals require separate evidence.

---

## 1. Product vision

> **InstalEase is the operating system for businesses that sell on installments.** It covers the whole sale: onboarding the customer, checking risk, signing the agreement, collecting money, recovering overdue amounts and closing the account.

| Market | Phase | Positioning |
|---|---|---|
| 🇵🇰 Pakistan | Launch | Replace paper *qist* registers and Excel for mobile, electronics, appliance and furniture retailers. Urdu/English, CNIC, cash/verified bank first; approved digital channels follow. Motorcycle/vehicle dealers require a separate legal/product gate |
| 🇺🇸 United States | Expansion 1 | Servicing for in-house financing (retail installment sales: furniture, appliances, electronics, powersports, "buy here pay here"). Compliance-first: card/ACH autopay, FCRA-compliant soft pulls |
| 🌍 International (GCC, UK, South Asia, Africa) | Expansion 2 | Region packs that configure currency, ID, payments, bureaus, language and legal templates per country |

**Core design principle: keep Pakistan defaults explicit and versioned.** Separate currency, identity, business calendars and provider adapters from core contracts/money. Do not build speculative engines for every market at launch. A US launch still requires jurisdiction-specific legal, disclosure, servicing, provider and operational work; it is not merely configuration plus adapters.

---

## 2. Competitive benchmark: modules other products ship

The research covered ranked roundups and vendor positioning (see §16). Rankings are unverified, so use them to see the feature landscape, not as a judgement of quality.

| Category | Examples | What they do well | What InstalEase should take from them |
|---|---|---|---|
| Rent-to-own / lease-to-own POS | EzeRenter, Centrix, cynergi\|suite, VersiRent | Deal records tied to **serialized inventory**, delivery, layaway | IMEI/serial-level stock, delivery tracking, repossession/return-to-stock |
| Installment loan servicing | Nortridge LMS, Bryt, Margill, timveroOS | Amortization engine, payment posting, **collections workflow**, audit trails | Versioned calculation engine, delinquency buckets, payment allocation rules |
| Checkout BNPL | Splitit, Klarna, Affirm | Instant decision, autopay, simple customer app | Customer self-service portal, autopay, a clear "next payment" home screen |
| Pakistan informal market | Paper registers, Excel, generic POS | Speed and familiarity | Offline-tolerant fast data entry, WhatsApp receipts, Urdu, guarantor-centric workflow |

**Gaps that differentiate InstalEase** (common weak points in the roundups):
1. Deep integrations with POS, accounting and payments.
2. A modern mobile UI for field collectors.
3. Explainable risk scoring for retailers who are not banks.
4. Multi-tenant SaaS with low setup cost for small shops.

---

## 3. Region-pack architecture (the key to PK → US → International)

```
core (region-agnostic)            region pack (pluggable per country)
├─ contracts & state machine      ├─ currency, minor units, rounding
├─ calculation engine (versioned) ├─ identity: CNIC | SSN/ITIN | Emirates ID | NI no.
├─ ledger / allocations           ├─ phone & address formats, holidays, timezone
├─ collections & workflow         ├─ tax rules (GST/FBR | US sales tax | VAT)
├─ risk scoring framework         ├─ legal templates & mandatory disclosures
├─ notifications/outbox           ├─ adapters: payments, KYC, credit bureau, messaging
└─ entitlements / billing         └─ locales: ur, en-PK | en-US, es-US | ar, en-GB
```

| Config key | 🇵🇰 Pakistan | 🇺🇸 United States | 🌍 Example: UAE |
|---|---|---|---|
| Currency | PKR (paisa minor unit) | USD (cents) | AED (fils) |
| Customer ID | CNIC 13-digit (masked) | SSN last-4 for display only, full SSN only through a vendor token | Emirates ID |
| Languages | Urdu (RTL), English | English, Spanish | Arabic (RTL), English |
| Payments | Cash, bank, JazzCash, Easypaisa, Raast via PSP, 1Link/Kuickpay bill-pay voucher | Card and ACH (e.g. Stripe), autopay with NACHA authorization | Card, local PSP |
| Messaging | WhatsApp Business (Cloud API), SMS | SMS with TCPA consent, email | WhatsApp, SMS |
| Credit data | In-house score; Tasdeeq/DataCheck only if membership is granted | Experian/Equifax/TransUnion via a reseller (soft pull) | AECB (verify access) |
| Key law (verify with counsel) | Credit Bureaus Act 2015, PECA 2016, contract law, SBP rules if financing | TILA/Reg Z, state RISA laws, ECOA/Reg B, FCRA, FDCPA/Reg F, TCPA, GLBA, UDAAP | Local consumer and data law |

**Data model direction:** add approved region/currency defaults to shops and persist the actual currency, region-policy version and timezone on contracts/transactions. Use a controlled identity-document model with type, issuing country, protected reference and masked display; tokenization/encryption and keyed matching hashes serve different purposes. Migrate existing CNIC records non-destructively rather than renaming/removing a column in place. No cross-currency allocation or FX conversion at launch.

---

## 4. Module catalogue

`●` = candidate tier entitlement, **not implemented or launch-approved**. Prices and limits per tier are hypotheses in §4a. Core receipts, balance/overdue explanations, disputes, essential servicing and security cannot be premium-only.

| # | Module | Starter | Growth | Pro | Enterprise | Notes |
|---|---|:-:|:-:|:-:|:-:|---|
| M1 | Customers & guarantors (Customer 360) | ● | ● | ● | ● | Duplicate detection by phone/ID hash |
| M2 | Installment plans & calculator (versioned engine) | ● | ● | ● | ● | Zero-charge and fixed markup first |
| M3 | Contracts, e-agreement & signature | ● | ● | ● | ● | Urdu/English PDF, OTP-signed consent |
| M4 | Payments: cash, bank, receipts | ● | ● | ● | ● | Numbered receipts, WhatsApp/PDF |
| M5 | Reminders (SMS/WhatsApp) | basic | ● | ● | ● | Message credits as an add-on |
| M6 | Dashboard & core reports | ● | ● | ● | ● | Due today, overdue, collected |
| M7 | Inventory & serial/IMEI tracking | — | ● | ● | ● | Stock reservation and return-to-stock |
| M8 | **Risk & credit scoring** (§5) | candidate in-house assessment | ● | ● | ● | External checks require independently approved source/package access (§5.1a); allowances are not usable until enabled |
| M9 | **Advanced collections & recovery** (§7) | essential servicing | ● | ● | ● | Basic overdue/contact/dispute servicing on every tier; advanced assignment/PTP tools may be premium |
| M10 | Online payments (JazzCash/Easypaisa/Raast/bill-pay) | — | ● | ● | ● | Only after the PAY-02 gate |
| M11 | Customer portal / PWA app | basic | ● | ● | ● | Statement, pay now, NOC download |
| M12 | Multi-branch & team roles | 1 branch | 2 | 5 | unlimited | Capability-based roles |
| M13 | Advanced analytics (PAR, roll rates, vintages) | — | — | ● | ● | §9 |
| M14 | Accounting & export (ledger, QuickBooks/Xero, CSV) | CSV | CSV | ● | ● | Journals per roadmap §6 |
| M15 | Investor / capital partner ledger (PK) | — | — | ● | ● | Common PK model. Needs legal/Sharia review |
| M16 | White-label branding & custom domain | — | — | logo | ● | |
| M17 | Public API & webhooks | — | — | read | ● | API keys per tenant, rate limits |
| M18 | AI assistant (opt-in) | — | — | ● | ● | Assistive only, see §10 |
| M19 | Audit log & maker-checker | ● | ● | ● | ● | Never paywall security |
| M20 | SSO/SAML, data residency, SLA | — | — | — | ● | US/International enterprise |

**Pay-per-use add-ons:** credit-check requests (Basic / Standard / Premium, run by the Super Admin desk), identity verification (KYC), WhatsApp/SMS message packs, e-sign envelopes and extra storage.

---

## 4a. Pricing & billing: Pakistan launch (low-cost for startups)

### 4a.1 Market anchors

- `src/app/apply-shop/page.tsx` reads `subscription_plans` and falls back to **PKR 2,999** in the browser. The previously cited 2,999 / 5,999 / 9,999 ladder is a legacy planning reference, not verified live billing.
- Comparable Pakistani POS/accounting SaaS lists at about **PKR 2,500–6,500 a month**: for example, Hulm POS starts at PKR 2,500 for 1 user and HysabOne at about PKR 6,563 billed yearly.
- A small installment shop compares any price against "a free register and Excel".
- So the entry price must be **below a POS subscription** and pay for itself by recovering **one extra overdue installment a month**.

### 4a.2 Pricing best practices applied

1. **Value metric = active contracts.** This grows with the shop's business and is easy to understand. Users and branches are secondary limits.
2. **Free to start, no card or advance payment needed.** Removes the trust barrier for first-time SaaS buyers.
3. **Three paid tiers plus Enterprise**, with the middle tier as the obvious choice (anchor effect).
4. **Yearly prepay = 2 months free** (about 17% off). This improves cash flow and retention.
5. **Candidate founding-shop offer:** up to 100 shops, subject to approved economics and published terms. Define the discounted first-year amount and second-year renewal cap separately; “50% off for 12 months” is not the same as a 24-month discounted price lock. Feedback may be requested; testimonials are optional and require separate permission.
6. **Never paywall safety:** audit log, backups, receipts, customer statements and data export are included on every plan.
7. **Usage costs are passed through transparently:** WhatsApp, SMS, credit checks and KYC are sold as prepaid credits at provider cost plus a fixed margin, so heavy users cannot make a plan unprofitable.
8. **Local payment methods:** JazzCash, Easypaisa, bank transfer/IBFT and later Raast. Monthly invoices are sent by WhatsApp with a payment link.
9. **Prices shown tax-inclusive or exclusive consistently** (decide with your tax adviser; FBR/provincial sales tax on services may apply). Every payment gets a tax-compliant invoice.
10. **Price changes:** 30 days' notice; existing yearly subscribers keep their price until renewal.

### 4a.3 Proposed plans (validate with 10–15 shop interviews before launch)

| | **Free** | **Starter** | **Growth** ⭐ | **Pro** | **Enterprise** |
|---|---|---|---|---|---|
| Monthly | PKR 0 | **PKR 1,499** | **PKR 2,999** | **PKR 5,999** | From PKR 12,000 (custom) |
| Yearly (2 months free) | — | PKR 14,990 | PKR 29,990 | PKR 59,990 | Custom |
| Illustrative exact 50% monthly price (first 12 months) | — | PKR 749.50 | PKR 1,499.50 | PKR 2,999.50 | — |
| Active contracts | 25 | 150 | 600 | 2,500 | Unlimited/custom |
| Staff users | 1 | 2 | 5 | 15 | Custom |
| Branches | 1 | 1 | 2 | 5 | Unlimited |
| Customers, contracts, calculator, receipts, portal (basic) | ● | ● | ● | ● | ● |
| SMS/WhatsApp reminders | Manual share link | ● (credits) | ● (credits) | ● (credits) | ● |
| Advanced collections (assignment, PTP, collector tools) | Essential servicing | Essential servicing | ● | ● | ● |
| Inventory + IMEI/serial | — | — | ● | ● | ● |
| Online payments (JazzCash/Easypaisa) | — | — | ● | ● | ● |
| Analytics (PAR, roll rates), investor ledger | — | — | — | ● | ● |
| Candidate Basic credit-check allowance / month, only when service is approved and enabled | — | — | 2 | 10 | Custom |
| White-label, API, SSO, SLA | — | — | — | Logo only | ● |
| Support | Help center | WhatsApp (business hours) | WhatsApp priority | Phone + onboarding call | Account manager |

**Why these numbers:**
- **Starter at PKR 1,499** is below the cheapest POS anchor, so it is easy for a one-shop owner to say yes.
- **Growth at PKR 2,999** keeps today's Basic price but includes far more, which nudges shops to upgrade.
- **Pro at PKR 5,999** replaces today's PKR 9,999 top plan and sits within the POS range.
- The 150 / 600 / 2,500 contract limits roughly match a small shop, an established shop and a multi-branch dealer.

**Commercial gate:** these are interview hypotheses, not validated willingness-to-pay or margins. Define “active contract,” billable staff, monthly allowance boundaries, taxes, rounding, discount stacking, unused credits and downgrade behavior. Model net revenue after discounts, support/analyst time, payment fees, messages, storage, refunds and tax before offering free checks or “unlimited” usage. Legacy prices remain references only.

**Over-limit:** the shop is notified at 80% and 100% of its contract limit. After that it can either upgrade or buy **+50 active contracts for PKR 300 a month**. Existing contracts are **never** blocked. Only creating new contracts pauses after a 7-day grace period.

### 4a.4 Add-on credits (prepaid wallet)

| Add-on | Pricing rule | Example placeholder |
|---|---|---|
| WhatsApp template messages | Current contracted provider tariff + approved margin; validate charging unit, category, market and tax | Packs with explicit billable units and expiry |
| SMS | Aggregator cost + 20–30% | Packs of 500 / 2,000 |
| Credit check: Basic / Standard / Premium (§5.1a) | Source cost + analyst time + margin | PKR 199 / 499 / 1,499 (validate against bureau/KYC quotes) |
| Extra storage | Cost + margin | Per 10 GB |
| Onboarding & data import from Excel/register | One-time fee; waived for yearly plans | PKR 2,500–5,000 |

### 4a.5 Billing lifecycle (platform → shop)

```
signup → FREE (no time limit, within limits)
      └─ upgrade → 14-day full Growth trial (no payment) → choose plan → invoice
ACTIVE ─(invoice unpaid at due date)─► GRACE 7 days (consent-aware reminders day 0/3/6)
      ─► SERVICING-ONLY (can view, print statements, record payments on existing contracts;
                     cannot create new contracts)  — 23 days
      ─► SUSPENDED (approved owner/customer capabilities) ─► reviewed retention/legal-hold policy
Reactivation: confirmed payment → entitlement recovery; preserve all posted history.
```

**Billing rules:**
- Prices, limits and entitlements live in a **server-side plan catalog with versions**. The browser never decides the price (fixes roadmap F14).
- Upgrades are prorated immediately. Downgrades take effect at the next renewal and keep all data; limits apply only to *new* contracts.
- **Manual payments** (bank/IBFT slip) go to the Super Admin billing queue for maker-checker approval. Gateway payments activate automatically after a verified callback.
- Each invoice has an invoice number, tax lines, PDF and payment reference, and is sent by WhatsApp and email.
- Customer installment collections and shop SaaS billing are **completely separate ledgers** (roadmap §6.1).
- Metrics to watch: free→paid conversion, monthly churn (aim < 3%), ARPA, payback < 6 months, gross margin > 70% after message/infra cost.
- All durations are proposed. Approve a capability matrix for owner, staff and customer in each state; preserve required statements, support and record retention. Suspension does not authorize deleting financial history after a fixed 90-day timer.
- Prepaid credits are shop-scoped service entitlements by default, not transferable money: no cash-out, person-to-person transfers or customer-funds custody. Separate reservations, consumption, refunds and expiries with immutable movements.

### 4a.6 Later: US and international pricing

- Use separate USD price books: e.g. Starter $29, Growth $79, Pro $199, Enterprise custom. Validate these against US competitors.
- Card/ACH billing via Stripe, US sales tax handled by the billing provider.
- A region pack decides which price book a shop sees. Never show PKR prices to a US signup or the reverse.

---

## 5. Credit score, risk and defaulter checks

### 5.1 Important legal reality: read this before building

- **Pakistan:**
  - **eCIB** is the State Bank of Pakistan's credit reporting system for regulated financial institutions. It does not produce a score, and retailers generally cannot query it directly (verify with SBP).
  - Pakistan's licensed private bureaus are **Tasdeeq** (Aequitas, licensed 2018) and **DataCheck** (licensed 2019), under the **Credit Bureaus Act 2015**. The Act lets bureaus collect data from retailers, telecoms and utilities. That makes a **member/data-furnisher agreement** with a bureau the realistic route. No public self-serve API was found, so **contact both bureaus for membership terms, pricing and API specs.**
  - **NADRA Verisys** (CNIC check) is mostly licensed to SBP-regulated entities and approved partners. Small shops will not get direct access. Possible routes: a licensed KYC partner, or a partnership with a regulated lender/bank or EMI.
  - **A cross-shop "defaulter list" run by InstalEase could amount to operating an unlicensed credit bureau.** It also creates defamation and PECA privacy risk. Build it only as described in §5.3 Layer 2, with written legal approval first.
- **United States:**
  - A soft pull is still a consumer report under the FCRA. It needs a **permissible purpose**, consent capture and **adverse-action notices**. ECOA/Reg B applies to credit decisions.
  - Access goes through a bureau-approved reseller or platform, after a site inspection or onboarding.
- **Everywhere:** CNIC OCR and photo uploads are data-entry aids. They do not verify identity (roadmap §11).

### 5.1a Operating model: paid credit check, run only by Super Admin

**Decision:** shops **never** query bureaus, NADRA/KYC partners or cross-shop data directly. A shop **requests** a credit check for one specific customer and **pays** for it. The platform's **Super Admin** credit desk runs the check across several sources and returns a report. The only check that runs inside the shop is the Layer 1 in-house score.

**Why this model:**
- A platform-level contract is a commercial objective, not an assumed permission. Each source must explicitly authorize the platform's role, each shop's eligibility/purpose and any onward summary use.
- Raw bureau and ID data stays with the platform, so shops cannot fish for data or misuse it.
- Every lookup has a named operator, a stated purpose and the customer's consent.
- Credit checks become a revenue stream.

**Request → report flow**

```
SHOP (owner / credit_manager)          PLATFORM (super_admin credit desk)            CUSTOMER
1. Select customer + contract draft
2. Capture consent (OTP) ─────────────────────────────────────────────────────────► OTP / signed consent
3. Choose package, pay fee
   (wallet credits / JazzCash / invoice)
4. Request enters queue ──────────► 5. Assign analyst; verify consent & payment
                                    6. Run sources (per package, see table)
                                    7. Compile report: summary, risk band,
                                       flags, sources used, confidence, notes
                                    8. Second-person review (maker-checker)
                                       for "decline-level" findings
9. Receive report in Customer 360 ◄── 10. Publish; audit log; notify shop
   (summary view, expiry date)                                                  ◄── Customer notified a check was done;
                                                                                    can request copy / dispute
```

**Request states:** `draft → awaiting_consent → awaiting_payment → queued → in_progress → under_review → completed` with branches `needs_info` (the shop must supply missing data), `cancelled_refunded` and `failed_refunded` (a source is unavailable and no report can be produced).

**Check packages** (prices are placeholders to validate against source costs plus analyst time):

| Package | Sources the Super Admin checks | Turnaround target | Indicative fee |
|---|---|---|---|
| **Basic** | InstalEase platform history (Layer 2, if legally approved), phone/OTP and SIM ownership check where available, duplicate/fraud flags across tenants (internal only) | Same business day | PKR ___ |
| **Standard** | Basic + identity verification through a licensed KYC partner (Verisys route) + guarantor ID check | ≤ 24 h | PKR ___ |
| **Premium** | Standard + bureau report (Tasdeeq/DataCheck, under the platform's membership) + reference calls (employer/neighbour, with consent) + address/field verification by a partner agent (optional) | ≤ 48–72 h | PKR ___ |
| US (later) | Soft pull via FCRA-compliant reseller + identity/KYC vendor + bank-income verification | Per vendor SLA | USD ___ |

**What the shop receives (summary report):**
- A risk band (A–E) with the top reason codes.
- Identity verified: yes/no/partial.
- Active obligations found: count, plus whether any is overdue.
- Fraud/watch flags.
- The analyst's recommendation (approve / approve with conditions such as higher down payment or a guarantor / manual caution / decline-level risk).
- The sources used, the report date and an **expiry of 30 days** (configurable).

The **shop does not receive** raw bureau files, full CNIC/NADRA data or other shops' identities and amounts, unless a bureau's terms and the law explicitly allow it.

**Rules:**
- **The report is decision support.** The final credit decision stays with the shop and is recorded with its reason.
- **Consent first.** No consent, no check. Consent states the purpose, the sources and that a fee applies to the shop (not to the customer).
- **Per-subject only.** One request covers one named customer (plus that contract's guarantors if the package includes them). There is no bulk or list search.
- **Least privilege inside the platform:** create the platform capability `credit_analyst` (a super-admin sub-capability). Analysts see only assigned requests, and every source query is logged with request ID, source, operator, time and result.
- **Source-use permission; no summary loophole:** confirm in writing that the relevant membership allows client-shop/service-bureau use and the intended derived output. If prohibited, do not query for that purpose or publish an analyst summary. Disable the source/package until written permission and legal review exist; consent or a disclaimer cannot override source restrictions.
- **Billing:** pay up front from prepaid **credit-check wallet credits**, gateway payment or a monthly invoice for Enterprise. Refund automatically on `failed_refunded`. GST/tax applies per FBR rules (verify).
- **Plan allowance:** the Growth, Pro and Enterprise plans include free Basic checks each month (2 / 10 / custom, see §4a), and extra checks are billed per use. The Starter plan can still buy checks one at a time.
- **Customer rights:** customers can see that a check was run, by which shop and when. They can request their summary and raise a dispute. Disputes go to the Super Admin queue with an SLA.
- **Retention:** keep raw source responses for the minimum period agreed with counsel, then delete them, keeping only the summary plus the audit record.
- **Availability:** Basic is not automatically permissible just because it avoids a bureau. Cross-tenant signals, SIM ownership, identity matching and guarantor checks each need their own lawful source, purpose, consent/authority and disclosure rules. Never fill an unavailable source with an inference presented as verified.
- **Subject isolation:** guarantors are separate data subjects with their own required consent/authority; a customer's OTP does not authorize their checks.
- **Capability separation:** the platform controls the service, but routine analysts are not general super-admins. Use assigned-request access, independent review and audited publication; document emergency access separately.
- **Source provenance:** distinguish verified, not found, unavailable, disputed and expired. “No match” is not proof of good credit. Include freshness and allowed reuse; new purpose, expired consent or a material correction requires re-evaluation.
- **Request/payment states:** payment/credit reservation and source-work state are separate. Define cancellation before work, partial source failure, customer consent withdrawal, reservation expiry and refunds without duplicate billing. Do not promise an automatic refund of a consumed vendor fee without approved terms.
- **Disputes:** mark contested signals promptly, stop inappropriate escalation, route correction to source/analyst and track corrected reports plus affected decisions. Set an approved response/resolution SLA before launch.

### 5.2 Three-layer risk architecture

```
┌──────────── Layer 3: External licensed data (adapters, pay-per-use) ────────────┐
│ SUPER ADMIN ONLY — paid per request (§5.1a). PK: Tasdeeq/DataCheck, Verisys/KYC  │
│ US: Experian/Equifax/TransUnion soft pull via reseller; Plaid-style bank income  │
│ Intl: local bureau adapters (CRIF, Experian intl., AECB, SIMAH …)                │
├──── Layer 2: InstalEase Trust Network (SUPER ADMIN ONLY, OFF, legal gate) ──────┤
│ Consent-based, hashed-ID match: "has active / overdue obligations on platform"   │
│ Yes/No + count only — no shop names, no amounts, dispute & correction workflow   │
├──────────── Layer 1: In-house assessment (checklist; scorecard later) ──────────┤
│ Shop's own history + application data → explainable scorecard → policy band A–E  │
└──────────────────────────────────────────────────────────────────────────────────┘
                         ↓
         Decision support for credit_manager (never auto-reject in v1)
```

### 5.3 Layer details

**Layer 1: In-house assessment.** Start with a reviewed affordability checklist. A later points-based scorecard can be explainable and versioned without external data, but still requires validation before influencing credit terms.

| Factor | Example signal | Example points (configurable) |
|---|---|---|
| Repayment history in this shop | On-time ratio, max DPD, settled contracts | 0–35 |
| Current exposure | Open balance relative to declared income | 0–20 |
| Down payment | % of cash price | 0–15 |
| Stability | Months at address/job, verified phone tenure | 0–10 |
| Guarantor strength | Verified guarantor with good history | 0–10 |
| Verification completeness | ID checked, documents present, references reached | 0–10 |

| Band | Score | Suggested default policy (shop-editable within platform caps) |
|---|---|---|
| A | 80–100 | Standard terms, any approved tenure |
| B | 65–79 | Standard terms, guarantor optional |
| C | 50–64 | Higher down payment, shorter tenure, guarantor required |
| D | 35–49 | Manager approval + 2 guarantors or cash only |
| E | < 35 on a valid completed assessment | Manual review only; never auto-approve |
| Not assessed / insufficient data | No valid score or band | Request missing information or manual review; never equate with bad credit |

- Every score stores `score_version`, inputs snapshot and **reason codes** (top 3 factors). This lets the shop explain a decision, and the US needs it for adverse action.
- "Not enough data" is its own state, not a low score (roadmap §5.3).
- The example weights/bands are unvalidated hypotheses, not a calibrated probability of default or official bureau score. Begin with a human-reviewed affordability checklist; pilot scorecards in shadow mode before using them to influence terms.
- Review factors for discrimination/proxy effects, data quality and appeals. Record policy overrides and subsequent outcomes; do not infer fairness from a human having clicked “approve.”

**Shop-level "Do-not-finance" / watch list (tenant-private).**
- Add a customer with a reason category (fraud, absconded, repossession, legal dispute), evidence, the staff member and an expiry/review date.
- Only that shop sees it. It requires owner approval. Statuses are watch, blocked and cleared.
- Never publish names, photos or "defaulter" posts publicly. Never message family or employers outside the consented guarantor.

**Layer 2: Trust Network (optional, legal gate required; queried only by the Super Admin credit desk inside a paid request, never by shops).**
- The customer consents at application ("I allow InstalEase shops to check whether I have active installments").
- Match on a keyed hash (HMAC) of the normalized ID number, never the raw CNIC.
- The response is limited to: number of active contracts on the platform, whether any is 30+ DPD, and when the latest was opened. No shop identity and no amounts.
- Required alongside it: data-subject access, dispute and correction within a defined SLA, an audit of every lookup, and rate limits so the network cannot be scraped.
- Preferred long-term route: **become a data furnisher to Tasdeeq/DataCheck** instead of running a private bureau.

**Layer 3: External adapters (Super Admin credit desk only).**
- Use one `CreditBureauAdapter` interface per region with `requestReport(consentId, subject)` and `parse() → normalized {score, tradelines, inquiries, flags}`.
- Every pull requires a stored consent record (text version, timestamp, IP/device, staff member) and a permissible-purpose code.
- Cost passes through to the shop as usage-billed credits. Results are cached per consent window and never shared across tenants.

### 5.4 Risk data model (additions)

`identity_documents`, `consents (purpose, text_version, granted_at, revoked_at)`, `risk_assessments (customer_id, contract_id, score, band, version, reason_codes, inputs_json)`, `bureau_requests (provider, consent_id, status, cost, response_ref)`, `watchlist_entries (shop_id, customer_id, reason, evidence_ref, status, expires_at)`, `network_lookups (hashed_subject, requesting_shop, result, consent_id)`.

Credit desk (§5.1a): `credit_check_packages (code, region, sources[], price_minor, currency, sla_hours, active)`, `credit_check_requests (shop_id, customer_id, contract_id, package, consent_id, payment_ref, status, assigned_analyst, requested_by, expires_at)`, `credit_check_source_results (request_id, source, operator_id, queried_at, status, normalized_json, raw_ref, cost_minor)`, `credit_reports (request_id, band, reason_codes, recommendation, summary, reviewed_by, published_at)`, `credit_wallets / credit_wallet_ledger (shop_id, credits, movements)`, `credit_disputes (report_id, raised_by, status, resolution)`. RLS: shops read only `credit_reports` summaries for their own requests; source results are visible to `credit_analyst`/`super_admin` only.

---

## 6. Rebuilt end-to-end business flow

```
LEAD ─► KYC ─► RISK ─► QUOTE ─► APPROVAL ─► AGREEMENT ─► DELIVERY ─► SERVICING ─► CLOSE
 │       │      │       │         │            │            │            │           │
 walk-in CNIC/  score   server-   maker-       e-sign/OTP,  IMEI/serial  reminders,  settle →
 WhatsApp phone band +  priced    checker,     Urdu/Eng     stock out,   payments,   NOC +
 link,   OTP,   watch-  schedule  reasons      PDF, down    photo proof  allocation  receipt
 referral guar- list    (engine                payment      of handover  collections archive
         antor  check   v-n)                   receipt                   (§7)
```

| Step | Owner | System guarantees |
|---|---|---|
| 1. Lead/intake | sales_rep | Duplicate check (phone/ID hash), draft auto-save |
| 2. KYC | sales_rep | Phone OTP, ID capture (OCR assists), guarantor OTP consent |
| 3. Risk | system → credit_manager → (optional) super_admin credit desk | Layer 1 score + watchlist; optional **paid credit-check request**: consent → payment → Super Admin multi-source check → summary report (§5.1a) |
| 4. Quote | system | Server-calculated, versioned, expiring; any change makes customer review stale |
| 5. Approval | credit_manager | Cannot approve own application; band-based limits |
| 6. Agreement | customer + staff | Immutable terms snapshot, signature/OTP evidence, down payment posted |
| 7. Delivery | staff | Stock unit linked to contract; delivery proof; contract → `active` |
| 8. Servicing | system + cashier | Schedule, reminders, payments, allocation, receipts |
| 9. Delinquency | collector | DPD ladder, PTP, visits (§7) |
| 10. Close | system + authorized reviewer for exceptions | Reconciled settlement, early payoff, versioned **NOC/clearance certificate**, retention; warranty rights follow separate sale terms and do not automatically end at payoff |

**Exception paths (each needs its own approval and accounting):** early settlement, partial return, exchange/upgrade (old contract settles into the new one), reschedule (new schedule version plus consent), repossession (stock returns as used/graded), write-off, death or hardship.

### 6.1 Bringing an existing shop onto InstalEase

- Import into an isolated staging batch first: customer mapping, contract terms, opening principal/charges, paid-to-date and outstanding schedules.
- Preview duplicates, rejected rows and totals before committing; never merge people solely because a phone number is shared.
- Finance approves a dated opening-balance journal and reconciles sampled statements against the shop's source records. Preserve original references; do not invent historical receipts/signatures.
- Use tenant-scoped batch IDs and idempotency, protected uploads and an auditable exception queue. Do not rerun a batch into duplicate balances.
- Roll back an unposted staging batch safely. Once money is posted, use approved corrections rather than deleting transactions.
- Pilot imports need a signed cutover/checkpoint and a process to prevent double recording in the old register and new system.

---

## 7. Collections & recovery module (premium core)

| Feature | Detail |
|---|---|
| DPD buckets | Current, 1–7, 8–30, 31–60, 61–90, 90+ (configurable) |
| Strategy ladder | Bucket-based task suggestions with contact limits, consent, quiet hours and dispute/hardship holds; legal/repossession action requires separate human/legal approval |
| Promise-to-pay (PTP) | Amount/date and outcome; broken promises create a review task, never automatic contact escalation, fees, default or repossession |
| Collector app (mobile PWA) | Assigned cases, masked data, server-confirmed receipts and cash handover; maps/GPS are optional, purpose-limited and consented where required; no continuous tracking |
| Call & visit log | Outcome codes (paid, PTP, not reachable, refused, wrong number, dispute) |
| Recovery | Repossession request → approval → inventory return → recovery value posted → balance recalculated |
| Guarantor workflow | Notify only within consent and policy; record each guarantor's liability separately |
| Conduct safeguards | No threats or public shaming; contact-time limits. US: FDCPA/Reg F frequency limits and TCPA consent |

**Collections holds:** disputed debt, wrong person/contact, deceased customer, hardship and withdrawn messaging consent trigger distinct reviewed handling. A PTP does not amend a signed schedule unless an approved reschedule is completed. Repossession is out of the initial retail pilot; title, notices, asset valuation, proceeds, customer rights and accounting require an approved jurisdiction-specific process.

---

## 8. Payments & integrations map

| Integration | 🇵🇰 | 🇺🇸 | Notes |
|---|:-:|:-:|---|
| Cash / bank transfer + proof | ● | ● | Maker-checker on proof |
| JazzCash, Easypaisa | ● | | Merchant accounts; fix F06/F07 first |
| Raast (via bank/PSP) | ● | | Needs partner bank agreement (F08) |
| 1Link / Kuickpay-style bill-payment voucher | ● | | Customer pays from any bank app with a reference number. Strong fit for PK (verify aggregator terms) |
| Card + ACH autopay (e.g. Stripe) | | ● | NACHA authorization, retry logic, failed-payment fees per state law |
| WhatsApp Business Cloud API | ● | ○ | Template messages, receipts, chatbot "balance?" |
| SMS (Twilio already present; local PK aggregators cheaper) | ● | ● | Consent and opt-out |
| E-sign | OTP-consent built-in | ESIGN/UETA-compliant provider | |
| KYC/identity | Licensed KYC partner (Verisys route) | Persona / Stripe Identity type vendors | Pay-per-use |
| Credit bureau | Tasdeeq / DataCheck (membership) | Tri-bureau via reseller | §5 |
| Accounting | CSV / Excel | QuickBooks Online, Xero | |
| Tax / e-invoicing | FBR POS integration where required (verify) | Sales tax engine | |
| PTA device status (mobiles, PK) | Verify whether an API exists; otherwise a manual check field | | Avoid financing non-PTA phones by mistake |

Every adapter goes through one interface per capability (`PaymentProvider`, `MessagingProvider`, `KycProvider`, `CreditBureauAdapter`). They are enabled per region and per tenant, with a feature flag, entitlement and secrets kept on the server only.

---

## 9. Analytics & reports (Pro tier)

- **Portfolio:** outstanding principal, PAR1/PAR30/PAR90 (portfolio at risk), collection efficiency (collected ÷ due), DPD roll rates, vintage curves by month of origination.
- **Sales:** approvals by band, conversion (lead → active), average ticket, down-payment mix, product/category margin.
- **Collectors:** amount collected, PTP kept %, visits, cash variance.
- **Risk:** default rate by score band (calibrates the scorecard), watchlist hits.
- **Owner daily digest** on WhatsApp/email: due today, collected yesterday, new overdue, cash variance.
- **Exports:** server-side, bounded, permission-checked and audited.

**Metric contracts:** define denominator, business timezone, as-of date, reversals, partial payments, exclusions and sample size before charting. PAR30 should use the approved outstanding-principal definition for contracts with the required delinquency threshold, divided by eligible outstanding principal—not a count of overdue installments. Separate gross receipts from net collections and pending provider funds. Score-band/roll-rate comparisons need mature cohorts; show “insufficient data” rather than misleading precision.

---

## 10. Premium differentiators

1. **WhatsApp-first experience:** customers ask for balance or next due date, get receipts and the NOC, and receive a payment link inside WhatsApp.
2. **Customer PWA:** installable, works on budget Android phones, Urdu RTL, "Pay now", statement, documents.
3. **Smart quote comparison:** show 3 plans side by side (tenure × down payment) with total cost. Builds trust and speeds up sales.
4. **Serial/IMEI lifecycle:** stock in → reserved → sold on installment → repossessed → refurbished → resold.
5. **Investor/partner ledger (PK):** tracks capital from partners and agreed profit share, with statements. Needs a legal/Sharia decision.
6. **Settlement certificates/NOC** issued only after reconciled closure. A QR verification link exposes minimal document-validity information, not public customer identity, balances or a reusable signed document URL; define access, expiry/revocation and corrected-certificate handling.
7. **Multi-branch command center:** branch league table, cross-branch customer lookup (same tenant).
8. **AI assistant (opt-in, assistive only):**
   - Drafts reminder messages in Urdu/English.
   - Pre-fills fields with OCR.
   - Flags anomalies (cash variance, unusual reversals).
   - Answers natural-language report questions such as "overdue > 30 days in Lahore branch".
   - **Never** approves credit, changes balances or sends collection messages on its own.
9. **Public API and webhooks** (Enterprise) for shops with their own e-commerce site.
10. **Offline-tolerant collector mode:** drafts first. Authoritative offline posting comes only after the roadmap §7 safeguards.

---

## 11. Modern UI/UX system

### 11.1 Principles

- **Finance-calm:** neutral surfaces, one brand accent, colour only where it means something (status/risk).
- **One primary action per screen.** Progressive disclosure through the wizard (roadmap §5.2).
- **Speed for staff:** command palette (Ctrl/⌘ K), keyboard-first tables, global search by name/phone/contract no.
- **Mobile-first for everyone** (most users are on Android phones; see §11.4); desktop adds density for owners and credit managers who sit at a counter or office.
- **Bilingual:** Urdu RTL with `dir="rtl"` and logical CSS properties (`ms-*`/`me-*`). Numbers and money stay LTR inside RTL text.
- **WCAG 2.2 AA**, 44px targets, visible focus, reduced-motion support.

### 11.2 Design direction: "Ledger Lights" (Coco theme merged with the purple plan)

**Source:** the user's Coco theme (`Kashif/Coco/dashboard/theme.css`) uses black surfaces, Oswald + DM Sans, and three brand colours: yellow `#ffba00`, green `#00843d` and red `#cc3433`. The Coco file itself notes that these colours were taken from zero-restaurant.com. For InstalEase they are reused only as **status meanings**, not as a copied brand: the purple stays the InstalEase identity.

**The idea:** an installment business has three states of money: **due**, **paid** and **overdue**. Coco's three colours map onto them exactly, so they become the product's visual language:

| Colour | Meaning everywhere in InstalEase | Used for |
|---|---|---|
| 🟡 Yellow (Coco FOOD) | **Due / action needed / primary action** | "Collect payment" button, due-today items, primary CTAs in Night theme |
| 🟢 Green (Coco SNACK) | **Paid / received / healthy** | Paid installments, receipts, band A–B, positive KPIs |
| 🔴 Red (Coco BEVERAGE) | **Overdue / risk / destructive** | Overdue installments, band D–E, blocked/watchlist, delete |
| 🟣 Purple (InstalEase) | **Brand / navigation / links / focus** | Logo, active nav, links, focus ring, selected states |

**Signature element (spend the boldness here):** the **payment-health bar**. Coco's 3-colour brand stripe becomes a live, proportional bar on every contract, customer row and portal home, showing the paid, due and overdue shares of the schedule. An owner can scan a list of 200 customers and see trouble without reading a number. Everything around it stays quiet. Each segment has a text label and an `aria-label` (e.g. "8 paid, 1 due, 3 overdue"), so the bar never relies on colour alone.

Define whether the bar represents installment **counts** or **money** and label it accordingly; never mix the two for partial/unequal payments. Show not-yet-due separately from due-today, and include pending/disputed status text where relevant. The bar is not a replacement for the ledger-derived balance.

```
Ali Raza — Samsung A55 — 12 × PKR 7,500
[██████████████████░░░░░░▓▓▓▓▓▓]  8 paid / 1 due / 3 overdue   PKR 22,500 overdue
  green                yellow  red
```

**Two themes, one token set** (user switch + system preference; the ThemeProvider already exists):

| Theme | Character | Best for |
|---|---|---|
| **Daylight** (default) | Near-white surfaces faintly tinted purple, ink text, yellow used as **fill only** | Owners/credit staff at a desk, printing, long reading |
| **Night (Coco)** | True black surfaces as in Coco, yellow primary, green/red lifted for contrast | Collectors at night, shop counters, users who prefer dark |

**Contrast check of the original Coco colours (WCAG 2.x ratios, computed):**

| Pair | Ratio | Verdict / fix |
|---|---|---|
| Yellow `#ffba00` on black | 12.3 | ✅ Use as-is (Night primary) |
| Black ink on yellow | 12.3 | ✅ Button text on yellow is always black |
| Green `#00843d` with white text | 4.8 | ✅ OK for filled chips/buttons |
| Red `#cc3433` with white text | 5.1 | ✅ OK for filled chips/buttons |
| Green `#00843d` text on black | 4.4 | ❌ Lift to L≈0.72 for Night-theme text |
| Red `#cc3433` text on black | 4.1 | ❌ Lift to L≈0.70 for Night-theme text |
| Yellow text on white | ≈1.7 | ❌ Never use yellow as text in Daylight; use amber ink L≈0.50 |
| Muted `#c0c0c0` on black | 11.5 | ✅ |

**Coco colours converted to OKLCH:**
- yellow `oklch(0.831 0.171 81.5)`, green `oklch(0.536 0.146 150.6)`, red `oklch(0.560 0.189 26.1)`
- black `oklch(0 0 0)`, surface `#111` → `oklch(0.178 0 0)`, surface-2 `#171717` → `oklch(0.205 0 0)`
- line `#262626` → `oklch(0.269 0 0)`, muted `#c0c0c0` → `oklch(0.808 0 0)`

**Token set** (keeps the shadcn names used by `src/app/globals.css` and adds semantic tokens; re-check contrast with a tool after any change):

```css
/* ── Daylight (default) ───────────────────────────── */
:root {
  --background: oklch(0.99 0.004 293);
  --foreground: oklch(0.20 0.02 293);
  --card: oklch(1 0 0);                 --card-foreground: var(--foreground);
  --popover: oklch(1 0 0);              --popover-foreground: var(--foreground);
  --muted: oklch(0.965 0.008 293);      --muted-foreground: oklch(0.48 0.02 293);
  --border: oklch(0.91 0.01 293);       --input: oklch(0.91 0.01 293);

  --brand: oklch(0.52 0.22 293);        /* InstalEase purple: nav, links */
  --ring: var(--brand);
  --primary: var(--brand);              --primary-foreground: oklch(0.99 0 0);
  --secondary: oklch(0.95 0.03 293);    --secondary-foreground: oklch(0.30 0.10 293);
  --accent: oklch(0.96 0.06 85);        --accent-foreground: oklch(0.30 0.06 70);

  /* Ledger Lights (Coco hues): *-fill = backgrounds, *-on = text on fill, *-ink = text on surface */
  --due-fill: oklch(0.831 0.171 81.5);   --due-on: oklch(0 0 0);   --due-ink: oklch(0.50 0.12 70);
  --paid-fill: oklch(0.536 0.146 150.6); --paid-on: oklch(1 0 0);  --paid-ink: oklch(0.46 0.13 150);
  --late-fill: oklch(0.560 0.189 26.1);  --late-on: oklch(1 0 0);  --late-ink: oklch(0.50 0.19 26);
  --due-soft: oklch(0.97 0.06 85);  --paid-soft: oklch(0.96 0.04 150);  --late-soft: oklch(0.96 0.03 26);
  --destructive: var(--late-fill);
  --info: oklch(0.52 0.14 245);

  --risk-a: var(--paid-fill);  --risk-b: oklch(0.62 0.13 125);  --risk-c: var(--due-fill);
  --risk-d: oklch(0.65 0.17 50);  --risk-e: var(--late-fill);

  --chart-1: var(--brand);  --chart-2: var(--paid-fill);  --chart-3: var(--due-fill);
  --chart-4: var(--late-fill);  --chart-5: oklch(0.60 0.11 220);

  --radius: 0.625rem;   /* Coco 10px */
  --font-head: 'Oswald', 'Arial Narrow', sans-serif;
  --font-body: 'DM Sans', system-ui, sans-serif;
  --font-urdu: 'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif;
}

/* ── Night (Coco) ─────────────────────────────────── */
:root[data-theme="dark"], .dark {
  --background: oklch(0 0 0);           /* Coco #000 */
  --foreground: oklch(1 0 0);
  --card: oklch(0.178 0 0);             --card-foreground: var(--foreground);    /* #111 */
  --popover: oklch(0.205 0 0);          --popover-foreground: var(--foreground); /* #171717 */
  --muted: oklch(0.205 0 0);            --muted-foreground: oklch(0.808 0 0);    /* #c0c0c0 */
  --border: oklch(0.269 0 0);           --input: oklch(0.269 0 0);               /* #262626 */

  --brand: oklch(0.74 0.15 293);        /* lifted purple for links/focus on black */
  --ring: var(--brand);
  --primary: var(--due-fill);           --primary-foreground: oklch(0 0 0);      /* Coco yellow CTA */
  --secondary: oklch(0.205 0 0);        --secondary-foreground: oklch(1 0 0);
  --accent: oklch(0.269 0 0);           --accent-foreground: oklch(1 0 0);

  --due-ink: oklch(0.831 0.171 81.5);   /* yellow itself is readable on black */
  --paid-ink: oklch(0.72 0.15 150);     /* lifted from Coco green for >= 4.5:1 */
  --late-ink: oklch(0.70 0.17 26);      /* lifted from Coco red for >= 4.5:1 */
  --due-soft: oklch(0.26 0.06 81);  --paid-soft: oklch(0.24 0.05 150);  --late-soft: oklch(0.25 0.06 26);
}
```

Map these into Tailwind 4 with `@theme inline { --color-due: var(--due-fill); --color-paid: var(--paid-fill); --color-late: var(--late-fill); --font-heading: var(--font-head); … }`, following the existing `--color-primary` mapping.

**Typography** (taken from Coco, adapted for finance and Urdu):

| Role | Face | Rule |
|---|---|---|
| Page titles, KPI values, money figures | **Oswald** 500/600 | Condensed figures fit large PKR amounts in narrow mobile cards. Use `tabular-nums` |
| Body, forms, tables | **DM Sans** 400/500/700 | 14–16px body, line-height 1.5 |
| Urdu UI | **Noto Nastaliq Urdu** (reading) / **Noto Naskh Arabic** (dense tables) | Line-height ≥ 1.8; Oswald/DM Sans are Latin-only, so do the Urdu font switch with `:lang(ur)` |

The type scale follows the 1.25 ratio: 12 / 14 / 16 / 20 / 25 / 31 / 39. **Use sentence case.** Coco's ALL-CAPS headings and labels are dropped: Urdu has no capitals, so caps would make the two languages look different, and all-caps labels hurt scanning. Oswald still gives the bold Coco personality without capitals.

**Shapes and motion:**
- Radius: 10px for cards, 8px for inputs and buttons (both from Coco), full radius for status chips.
- KPI tiles keep Coco's "dark card + coloured icon square" pattern. Only **one** hero tile per dashboard is filled yellow: "Due today".
- Motion is limited to one orchestrated moment: the payment-health bar animates to its new value when a payment is recorded. Everything else uses state transitions of 150 ms or less, and `prefers-reduced-motion` is respected.

### 11.2a UX rules

1. **Money answers come first.** Every customer and contract view opens with: what is due, when, how much is overdue, and the action to take.
2. **One primary action per screen, using the active theme's primary token:** purple in Daylight, yellow in Night; yellow status fill does not make every due item a button. Secondary actions are neutral. Destructive actions are red with a consequence sentence ("Reverse receipt R-1042? The balance will increase by PKR 7,500").
3. **Fast counter workflow:**
   - Ctrl/⌘ K finds any customer by name, phone, CNIC last 4 or contract number.
   - "Record payment" can be completed in 3 taps or keys: amount pre-filled with the due amount, method remembered.
4. **Plain language:**
   - Use "Overdue 12 days", not "DPD 12" (DPD terms stay only in analytics).
   - Use "Paid", not "Settled txn".
   - Urdu copy is written by a native speaker, not machine-translated.
5. **Empty and error states give direction.**
   - Empty: "No customers yet. Add your first customer or import from Excel."
   - Unknown payment outcome: "Confirmation unavailable. Checking payment reference…" A lost response may follow a committed payment; query the original reference before offering a retry. Say “draft saved” only after durable local/server draft storage is confirmed.
6. **Collector mobile:**
   - Thumb-zone bottom bar, 48px targets.
   - Follow the user's saved theme or system preference; time-based switching is opt-in, not an unexpected 6 pm change.
   - The offline-draft badge is always visible.
7. **Customer portal:** the home screen shows only the next payment, the health bar, "Pay now" and the statement. Nothing else above the fold.
8. **Trust cues:** the receipt number, who recorded the payment and the time appear on every payment. The shop name and logo appear on every customer-facing screen and PDF.
9. **Accessibility:**
   - Status is never shown by colour alone (text label plus icon).
   - Visible purple focus ring.
   - WCAG 2.2 AA; tested at 200% zoom and in RTL.
10. **Measure it:** track task time for "new contract" (target ≤ 5 min) and "record payment" (≤ 20 s), plus error rate per form. Fix the worst screen each sprint.

### 11.3 Key screens to (re)design

| Screen | Pattern |
|---|---|
| Owner dashboard | KPI row in Coco tile style (only "Due today" is the yellow hero tile) → action queues (due today, overdue, approvals) → charts lazy-loaded |
| Customer 360 | Header (name, masked ID, risk band chip, watchlist flag, **payment-health bar**) → tabs: contracts, payments, documents, guarantors, timeline |
| Contract wizard | 8-step stepper with sticky summary panel (cash price, down, installment, total) |
| Collections board | Bucket/list views, PTP calendar; any bulk messaging requires per-recipient consent/hold checks, preview, rate limits and deduplication |
| Collector mobile | Route list, big "Record payment" button, offline draft indicator |
| Customer home | "Next payment: PKR 7,500 on 5 Dec", payment-health bar, Pay now using theme primary token, statement |
| Super-admin | Tenant health, approvals, billing, provider status, audited support access |

Shared states: skeleton loading, empty state with next action, error with retry, permission-denied with reason.

### 11.4 Mobile-first: one installable app for everyone (PWA)

**Reality:** most InstalEase users (shop owners, sales staff, collectors and customers) will use an **Android phone**, often a budget or mid-range device on patchy 3G/4G, sometimes shared. **Design for the phone first and scale up to desktop**, not the other way round.

**Current state:** the app has no web manifest, service worker or install prompt (`public/` and `src/app/layout.tsx` checked on 26 Nov 2026). Everything below is new work.

#### One app, every role

```
            ┌──────────────── InstalEase (one PWA, one install, one icon) ────────────────┐
 login ───► │ role/workspace router (server-checked, roadmap §3)                           │
            ├─────────────┬──────────────┬──────────────┬──────────────┬──────────────────┤
            │ Owner/Admin │ Sales/Credit │ Collector    │ Customer     │ Super Admin      │
            │ Today, Cust │ New sale,    │ My route,    │ Next payment,│ Approvals,       │
            │ Collections,│ Applications,│ Record cash, │ Pay now,     │ Credit desk,     │
            │ Reports     │ Customers    │ Day close    │ Statement    │ Billing, Tenants │
            └─────────────┴──────────────┴──────────────┴──────────────┴──────────────────┘
```

- Everyone installs the same app from the same link. After login, the app opens the right home screen for that person's role. One person can have several roles (e.g. an owner who is also another shop's customer) and switches between them with the workspace switcher.
- **Shop invite links** (`/join/<shop-code>`) let a customer or staff member install the app straight from a WhatsApp message. The app shows that shop's name and logo after login.
- Enterprise white-label: a per-shop manifest (name, icon, theme colour) is generated server-side, still from the same codebase.

#### PWA features (by phase)

| Feature | What the user gets | Phase |
|---|---|---|
| Web app manifest (`src/app/manifest.ts`): name, short name, 192/512 + maskable icons, `display: standalone`, theme colour = brand, `start_url: /?source=pwa` | "Install app" on Android/desktop; full-screen app with its own icon | 3 |
| Custom install prompt | Android: our own "Install InstalEase" button (via `beforeinstallprompt`), shown after the first successful action, not on first visit. iOS: a short "Share → Add to Home Screen" guide sheet | 3 |
| Service worker + public offline shell | Previously cached neutral shell shows connectivity/recovery guidance; no promise of private offline screens or instant loading | 3, optional independent gate |
| Offline non-financial drafts | Explicitly allowlisted drafts only after approved local-storage/key/purge and reconnect-validation tests; manual submit fallback when background sync is unsupported | Separate post-pilot gate |
| Web push notifications | Optional capability/permission-dependent notifications; generic lock-screen text without amounts/identities by default; in-app/pull refresh fallback | 4+, separately tested |
| Camera & file capture | Photograph CNIC, bank slip, product/IMEI, delivery proof directly from the form (`<input capture>`), compressed in the browser before upload | 3 |
| Web Share | "Share receipt" sends the PDF/image straight to WhatsApp | 3 |
| App update prompt | "New version ready. Tap to update" (no silent reload during data entry) | 3 |
| Google Play listing (Trusted Web Activity wrapper of the same PWA) | Users can find it in Play Store; builds trust in Pakistan | 6 |
| iOS App Store (Capacitor wrapper) | Only if US customers demand it | 7+ |

**Caching and security rules for the service worker:**
- Cache static assets with a cache-first strategy.
- Explicitly public pages may load network-first with a neutral-shell fallback.
- **Private pages and data bypass service-worker caching entirely:** authenticated HTML, RSC/Flight payloads, API/Supabase responses, customer images/documents and signed URLs. Only an explicitly public neutral shell may be an offline fallback.
- On logout or workspace switch, all caches, IndexedDB drafts and push subscriptions for that user are cleared (important on shared phones).
- Sensitive drafts require approved encryption/key handling, field minimization, expiry and lost-device tests. If protection cannot be demonstrated, persist no sensitive data; encryption with a key accessible to the same compromised script does not solve XSS.
- Tooling choice: **Serwist (configurator mode) + TanStack Query offline outbox**. See §11.5 for the reasons and the alternatives rejected.

#### Mobile responsive rules

| Rule | Detail |
|---|---|
| Design widths | Start at **360 × 640** (common Android). Breakpoints: 360 → 640 (`sm`) → 768 (`md`, tablet) → 1024 (`lg`, sidebar appears) → 1280 (`xl`) |
| Navigation | Phone: **bottom tab bar** with at most 5 role-specific items and a central yellow "+" action (New sale / Record payment). Tablet/desktop: left sidebar |
| Tables → cards | On phones every table becomes a list of cards: name, amount, payment-health bar, one action. Desktop keeps dense, sortable tables |
| Actions | Primary action in a **sticky bottom bar** within thumb reach. Use bottom sheets instead of centred modals |
| Forms | Single column, one topic per step. `inputmode="numeric"` for amounts, phone and CNIC. Auto-format CNIC `12345-1234567-1` and phone `03XX-XXXXXXX`. Input font ≥ 16px (stops iOS zoom). Labels above fields, errors under the field |
| Touch | Targets ≥ 48px, 8px spacing. Swipe on a list item gives quick actions (Call, WhatsApp, Record payment), always with a visible button alternative |
| Screen edges | Respect `env(safe-area-inset-*)` and use `dvh` units so bars aren't hidden behind the phone's gesture bar or keyboard |
| Feedback | Skeleton loaders, pull-to-refresh on lists, haptic-style button press states, toast after every save ("Payment saved. Receipt R-1042") |
| RTL | Urdu mirrors the bottom bar, swipe directions and icons with direction (back arrows); numbers stay LTR |

#### Performance budget for budget phones

- **Initial JS ≤ 200 KB gzipped** per mobile route; charts, PDF, OCR and signature pad are loaded only when opened.
- LCP ≤ 2.5 s and INP ≤ 200 ms (p75) on a mid-range Android over 4G; test with throttled "Slow 4G".
- Start with server pagination at about 20 items and explicit accessible “Load more”; infinite scroll is optional and must preserve focus/return position.
- Optimize public images and compress photos where readable; a 300 KB goal must not destroy ID, signature or evidence legibility. Private document delivery remains authorized and uncached.
- **Data-saver mode:** no charts and smaller images on mobile data. Shows a "last updated" time.

#### User-friendly by default

1. **Language first:** the very first screen asks "English / اردو" in large buttons. The choice can be changed anytime from the profile.
2. **Every icon has a text label** on mobile; no icon-only navigation.
3. **Guided first run:** a 4-step setup checklist (shop info → first product → first customer → first sale) with a progress bar, then the checklist disappears.
4. **WhatsApp help button** on every screen that opens a chat with support, pre-filled with the screen name.
5. **Large, clear money:** amounts in Oswald, with "PKR" and a thousands separator. The next due amount is always the largest text on the screen.
6. **Forgiving:** autosave on every form, undo for non-financial actions, confirmation summary before any money action.
7. **Low-literacy support:** icons + colours + words together (e.g. ✅ green "Paid", ⏳ yellow "Due", ⚠️ red "Overdue"). Short sentences. Optional voice-note attachment on collector visit logs.
8. **Works for people without the app:** customers can still get receipts by WhatsApp/SMS and statements printed at the shop.

#### Mobile home screens (wireframes)

```
 OWNER (phone)                    COLLECTOR (phone)                CUSTOMER (phone)
┌─────────────────────────┐      ┌─────────────────────────┐      ┌─────────────────────────┐
│ Al-Madina Mobiles   ⇄ 👤│      │ My route · 14 visits    │      │ Al-Madina Mobiles       │
│ ┌─────────────────────┐ │      │ ┌─────────────────────┐ │      │ Next payment            │
│ │ Due today  PKR 84,500│ │      │ │ Collected PKR 31,000│ │      │ PKR 7,500               │
│ │ 12 customers  [Open] │ │      │ │ Cash in hand        │ │      │ due 5 Dec (in 9 days)   │
│ └─────────────────────┘ │      │ └─────────────────────┘ │      │ [██████████░░▓▓] 8/12   │
│ Overdue  PKR 1,20,000 ▸ │      │ ▸ Ali Raza   7,500  2km │      │ ┌─────────────────────┐ │
│ Collected today 31,000  │      │   [Call][WA][Record]    │      │ │      Pay now        │ │
│ Approvals waiting  3  ▸ │      │ ▸ Sana B.   12,000  3km │      │ └─────────────────────┘ │
│ ─────────────────────── │      │   [Call][WA][Record]    │      │ Statement ▸  Receipts ▸ │
│ Recent payments …       │      │ …                       │      │ Agreement ▸  Help ▸     │
├─────────────────────────┤      ├─────────────────────────┤      ├─────────────────────────┤
│ 🏠  👥  (+)  💰  ☰      │      │ 🗺️  📋  (+)  🧾  ☰      │      │ 🏠  🧾  💬  ☰           │
└─────────────────────────┘      └─────────────────────────┘      └─────────────────────────┘
```

#### Acceptance criteria (mobile release gate)

- [ ] Every launch journey (new sale, record payment, approve, customer pay/statement) completes at 360 px width with no horizontal scroll, in English and Urdu.
- [ ] App installs on Android Chrome and iOS Safari, opens offline to the shell, and shows the offline banner.
- [ ] Logout on a shared phone leaves no cached customer data, drafts or push subscription.
- [ ] Browser-specific install/update/offline behavior is tested directly; performance and accessibility are measured separately. Do not rely on a Lighthouse PWA badge as release evidence.
- [ ] Tested on real devices common in Pakistan: a budget Android (2–3 GB RAM, e.g. Infinix/Tecno/Redmi class), a Samsung A-series, and one iPhone.
- [ ] Moderated test: 5 shop staff and 5 customers complete their main task on their own phones without help.

### 11.5 Selected approach: offline support and one codebase for web + mobile

**Decision (recommended):**
1. **One Next.js codebase** delivered as a PWA.
2. **Serwist** for the service worker.
3. **TanStack Query** (already installed) for offline data and an outbox of offline actions.
4. **Trusted Web Activity** for Google Play.

There is no separate React Native or Flutter app.

#### A. One codebase for every platform

```
                 ONE Next.js 16 codebase (this repo)
                               │
     ┌─────────────┬───────────┼──────────────┬──────────────────────┐
     ▼             ▼           ▼              ▼                      ▼
 Web (desktop)  PWA install  PWA install   Google Play app        iOS App Store
 browser        Android      iPhone/iPad   = TWA wrapper of the   = Capacitor shell
                (Chrome)     (Safari 16.4+  same PWA (Bubblewrap/  (ONLY if US/enterprise
                              for push)     PWABuilder), no code   demand it; must add native
                                            fork                   value to pass App Review)
```

| Option | Verdict | Why |
|---|---|---|
| **PWA + TWA (preferred direction)** | Candidate | Reuses the web codebase. Web and cached service-worker updates are not instantaneous; wrapper changes, store review/policies, signing and supported-device testing remain separate requirements |
| React Native / Expo | ❌ for now | Means a second UI codebase or a rewrite of the existing Next.js app, which doubles the work for a small team |
| Flutter | ❌ | A different language and a full rewrite |
| Capacitor for Android too | ❌ | TWA is simpler for Android. Keep Capacitor only for a possible iOS store app later |

**Rules that keep it "one code":**
- Responsive layouts and role-based screens, not platform forks.
- Use feature detection (`'serviceWorker' in navigator`, `'PushManager' in window`) instead of checking the platform.
- Any native wrapper only loads the production URL and adds store presence. Business logic never lives in the wrapper.

#### B. Service worker: preferred candidate and compatibility gate

| Option | Verdict | Notes |
|---|---|---|
| **Serwist, configurator mode** | Preferred candidate; compatibility spike required | Verify exact versions, maintenance, license, Next.js/Turbopack/Sentry build interaction and safe precache output against current official docs before approving packages. Automatically precaching prerendered output must never include private routes |
| `@serwist/turbopack` (route-handler mode) | Fallback | Also Turbopack-compatible; use it if configurator mode has issues with this project's build |
| Hand-written `public/sw.js` (Next.js PWA guide pattern) | ❌ for offline | Fine for push notifications only. For offline caching, precache manifests and cache versioning you would rebuild Workbox by hand, which is error-prone |
| `next-pwa` (original) | ❌ | Tied to webpack; not a fit for Next 16/Turbopack |

**Service worker scope (keep it small and safe):**
- **Precache:** explicitly public neutral offline page, licensed fonts, icons and approved static JS/CSS; inspect generated precache manifests for private content, tenant branding and secrets.
- **Runtime:**
  - Public navigation may use a reviewed network-first strategy; protected navigation is network-only with a neutral offline fallback.
  - Only public allowlisted images are cacheable; identity images, slips, signatures and signed document responses are excluded.
  - **`/api/*` and Supabase requests are NOT cached by the service worker.** Data offline is handled by the app layer below, where it can be scoped per user.
- **Push:** `push` and `notificationclick` handlers live in the same worker (Next.js guide pattern with VAPID keys); subscriptions are stored per user/device in the database.
- **Updates:** use a `skipWaiting` prompt, "New version ready. Tap to update". Never reload silently in the middle of a form.
- **Dev mode:** the service worker is disabled in `next dev` to avoid stale-cache confusion.

#### C. Offline data: proposed approach and separate safety gate

**Principle:** the server stays the single source of truth for money. Offline mode lets people **keep working and queue actions**; it never creates final payments or balances on the device (roadmap §6, §7).

| Option | Verdict | Notes |
|---|---|---|
| **TanStack Query + explicit persisted draft/outbox design** | Preferred candidate, separately gated | Existing query infrastructure can help, but persistence, mutation rehydration/default functions, ordering, conflict handling, retry authorization and durable status must be implemented/tested. Do not assume installing a persister creates a safe financial outbox |
| Serwist `BackgroundSyncQueue` (replay raw POSTs from the service worker) | ❌ for money | Replays requests invisibly: the user cannot see, edit or cancel them, and the server's auth or validation may have changed in the meantime |
| Dexie (full IndexedDB database) | Later if needed | Useful if offline data grows beyond a simple cache |
| PowerSync / ElectricSQL / RxDB (sync engines for Postgres/Supabase) | Later, only with evidence | Full offline-first sync. Powerful, but adds cost, complexity and a second security model. Consider only if offline **posting** becomes a real requirement |

**How it works in InstalEase:**

```
Future separately approved collection-capture experiment (not pilot scope)
   │  generate idempotency_key (UUID) + capture time/GPS on device
   ▼
TanStack mutation ──online──► server API ─► validates, posts, returns receipt no. ─► "Payment saved · R-1042"
   │
   └─offline──► stored in persisted outbox (IndexedDB, per user)
                 UI shows "Draft collection — NOT POSTED", not an official receipt
                     │ back online → reauthenticate, reauthorize, check versions,
                     │               explicitly confirm pending collection intent
                    ▼
                server checks idempotency_key → no duplicates even if sent twice
                    ├─ accepted  → final receipt number, outbox item cleared, WhatsApp receipt sent
                    └─ rejected  → item moves to "Needs attention" with the reason; user fixes or discards
```

| What works offline | Offline behaviour |
|---|---|
| Open app | Neutral public offline shell only; no previous private screen restored from service-worker cache |
| Collector route / customer data | Disabled offline at pilot launch; later requires explicit field allowlist, authorization lifetime, key/device model and purge tests |
| New customer / sale / visit drafts and photos | Non-sensitive drafts first; identity, financial and photo persistence require a separately approved protection model |
| Record cash collection | Online-only at launch. Offline capture is a later separate project; no official receipt or claim of recorded payment before server confirmation |
| Approvals, reversals, refunds, credit checks, settings, exports | ❌ Online only (needs server authority) |
| Customer portal "Pay now" | ❌ Online only |

**Security rules for offline data:**
- Persist only the queries that are allow-listed for offline use (route list, drafts), never whole-app caches or Super Admin data.
- The cache key includes user ID and workspace ID. **Logout or workspace switch wipes IndexedDB, Cache Storage and the push subscription.**
- Persisted data has a maximum age (24 h). Customer identity data is stored masked (CNIC last 4 only).
- Every offline-capable mutation carries an `idempotency_key`; the server enforces uniqueness (roadmap §6.2).
- Reusing a key with a different payload is a conflict, not a second action. A reconnect that finds an expired/revoked membership cannot resume drafts as the new account.
- Conflicts (e.g. the contract was settled at the counter while the collector was offline) are resolved by the server; the device shows the result, never overwrites.
- Include application/schema version and expiry on stored drafts; quarantine incompatible entries after an update instead of blindly replaying.
- Shared-device logout/account switch cancels in-memory retries, revokes server push bindings and removes previous local data; re-login must never resume another person's action.
- Browser background-sync support and device clocks are not authority. Use server time for posting, retain reported capture time separately, and offer visible manual recovery.

#### D. New dependencies to approve (phase 3–4)

| Package | Purpose | Phase |
|---|---|---|
| `@serwist/next`, `@serwist/cli`, `serwist` (exact versions TBD) | Public offline-shell build/caching, subject to compatibility and privacy spike | 3, optional |
| `@tanstack/react-query-persist-client` (+ async storage persister) | Candidate persistence for approved drafts; not permission to queue financial postings | Post-pilot safety gate |
| `idb-keyval` | Candidate IndexedDB helper only if the approved persistence design needs it | Post-pilot safety gate |
| `web-push` (server) | Send push notifications with VAPID keys | 4 |
| Bubblewrap CLI or PWABuilder (build tool, not app code) | Generate the Google Play TWA package and Digital Asset Links | 6 |

Pin exact versions when installing and check each package's current docs at that time. Run lint, type-check, tests and build after every addition.

---

## 12. US expansion checklist (Expansion 1)

Start only after Pakistan pilot metrics are stable. **US counsel is required. The items below are a research list, not legal advice.**

- **Legal model:** retail installment sale (dealer is the creditor) or loan servicing for a licensed lender. Check state-by-state RISA/licensing and rate caps. Rent-to-own has separate state laws.
- **Disclosures:** TILA/Reg Z (APR, finance charge, amount financed, total of payments, payment schedule) generated by the engine, with APR calculated per Reg Z Appendix J and tested.
- **Credit:** FCRA permissible purpose and consent, adverse-action notices with reason codes (Layer 1 reason codes help here), ECOA/Reg B fair-lending monitoring. No prohibited-basis variables in the scorecard.
- **Collections:** FDCPA/Reg F where applicable, TCPA consent for SMS/autodial, state collection rules.
- **Data security:** GLBA Safeguards Rule, SOC 2 Type II as a sales requirement, SSNs only through tokenized vendors.
- **Payments:** card and ACH autopay, NACHA rules, failed-payment handling, 1099/sales tax.
- **Product:** en-US/es-US, USD, US address/phone, state configuration, dealer-friendly onboarding.

## 13. International (Expansion 2)

- Pick markets on data: inbound demand, WhatsApp-heavy markets and installment retail culture (GCC, Bangladesh, Kenya/Nigeria, UK).
- Each market needs a region pack, a local payment adapter, privacy-law mapping (GDPR/UK GDPR, UAE PDPL, etc.), data-residency options and language/RTL support.
- Run a legal review per country before enabling any financing type that carries a charge.

---

## 14. Phased plan (merged with master roadmap)

| Phase | Window (indicative) | Scope | Exit evidence |
|---|---|---|---|
| 0–1 | Weeks 1–4 | Master roadmap P0 findings plus F20 baseline repair; RLS/grants, migration and dependency work; explicit Pakistan region/currency design | Baseline and security gates evidenced; no new exposure |
| 2 | Weeks 5–7 | Exact calculator, contract state machine, consent and human-reviewed affordability checklist; scorecard remains an optional later shadow-mode experiment | Golden tests and approved terms |
| 3 | Weeks 8–10 | Narrow mobile-first retail flow, Customer 360 and verified portal linkage, **atomic ledger/allocations, cash/bank reconciliation before pilot**, receipts and Urdu; public PWA shell only if independently tested | Master roadmap §12.2 pilot entry gate; full lifecycle reconciles |
| 4 | Weeks 11–13 | Extend the proven ledger to one approved gateway, safe reminders, essential servicing and SaaS entitlements; advanced collector/push features separately estimated | Replay-safe settlement and recoverable delivery; no automatic offline-payment rollout |
| 5 | Weeks 14–16 | Pilot fixes, accessibility/security/performance/recovery and approved GA release; deep inventory and cohort analytics deferred if not funded/tested | Pakistan GA checklist and release manifest, not catalogue completeness |
| 6 | Post-GA | **Google Play listing (TWA wrapper)**, **Super Admin credit desk** (request queue, packages, wallet billing, analyst console, report publishing, disputes), bureau membership (Tasdeeq/DataCheck) adapter, KYC partner, bill-pay voucher, investor ledger, AI assistant, public API | Each behind a flag and its own gate |
| 7 | Readiness-based; estimate after discovery | **US pilot:** approved legal model, jurisdiction/provider requirements, disclosures and servicing, localized UX/support, security evidence | Funded scope, counsel/provider approval, validated rules and explicitly authorized pilot; elapsed time is not a gate |
| 8 | Later | International region packs on demand | Per-country legal gate |

---

## 15. Decisions needed from the product owner

| # | Decision | Recommendation |
|---|---|---|
| D1 | Approve region-pack architecture now (small schema cost early) | **Yes** |
| D2 | Contact Tasdeeq and DataCheck about membership/data-furnisher terms | Yes, in parallel with phase 1 (long lead time) |
| D2a | Paid credit checks run **only by Super Admin** on request (§5.1a) | **Approved by product owner.** Still to decide: package prices, free monthly allowance, SLA, and whether bureau terms allow service-bureau use |
| D3 | Trust Network (cross-shop signal) | Keep **off** until a written Pakistan legal opinion; prefer the bureau-furnisher route |
| D4 | Pricing (§4a): Free / PKR 1,499 / 2,999 / 5,999 / Enterprise, founding-shop 50% off | Validate with 10–15 shop interviews; then replace the hard-coded 2,999/5,999/9,999 with a server-side plan catalog |
| D5 | Investor ledger and any profit-bearing plan | Legal/Sharia review before building |
| D6 | Adopt "Ledger Lights": purple brand + Coco yellow/green/red status colours, Daylight + Night (Coco) themes, Oswald/DM Sans (§11.2) | Yes; roll out per screen, starting with the dashboard and Customer 360 |
| D7 | US legal model (RISA dealer vs. servicer for lenders) | Decide with US counsel before phase 7 |
| D7a | One Next.js codebase as a PWA for all roles; Google Play via TWA; iOS store via Capacitor only if needed (§11.4–11.5) | **Yes.** Offline: Serwist (configurator mode) for the service worker + TanStack Query persisted outbox with idempotency keys. Approve the §11.5-D packages at phases 3–4 |
| D8 | New dependencies (e.g. Stripe SDK, WhatsApp, e-sign, i18n library) | Approve individually when each phase starts |

### Decision evidence and unresolved gates

- Preserve **D2a** as the recorded product-owner direction; link/date that approval before implementation. It is not evidence of source access, lawful service-bureau use or package availability.
- D1/D6/D7a remain architectural/design recommendations unless a separate approval record says otherwise. A preferred tool is not permission to install it.
- Publish one approved release manifest mapping module → tenant entitlement → region/provider gate → acceptance evidence. Unavailable credit packages must not consume paid or included allowances.
- Expand each optional module into an estimated issue only when its business case, staffing, data model, rights/consent and operating cost are clear.

---

## 16. Sources (checked 26 Nov 2026)

Treat vendor and roundup pages as indicative only. Confirm terms directly with each provider and with counsel.

**Revision 1.1 provenance:** the links below are inherited from the previous blueprint; this consistency review did not independently revalidate their current pricing, legal statements, API access or package-version claims. Competitive gaps, audience/device assumptions and price anchors remain discovery hypotheses. The source list is not a current legal/provider assessment.

- [SBP — Credit Information Bureau (eCIB)](https://www.sbp.org.pk/ecib/about.htm)
- [SBP — licensed credit bureaus](https://www.sbp.org.pk/f_links/f_links_credit_bureaus.asp)
- [Tasdeeq — Pakistan's first SBP-licensed credit bureau](https://tasdeeq.com/media)
- [Profit — "What's your credit history"](https://profit.pakistantoday.com.pk/2021/07/25/whats-your-credit-history)
- [Dawn — NADRA biometric/Verisys reporting](https://www.dawn.com/news/1893105/nadras-biometric-system-fully-functional)
- [Didit — Pakistan KYC (vendor page; Verisys access notes)](https://didit.me/solutions/countries/pakistan/)
- [nadra_verisys_flutter (community package; access notes)](https://pub.dev/documentation/nadra_verisys_flutter/0.1.2)
- [Gitnux — installment loan management software 2026](https://gitnux.org/best/installment-loan-management-software/)
- [Gitnux — rent-to-own software 2026](https://gitnux.org/best/rent-to-own-software/)
- [WifiTalents — installment software](https://wifitalents.com/best/installment-software/)
- [WifiTalents — in-house financing software](https://wifitalents.com/best/in-house-financing-software/)
- [Davis Wright Tremaine — SoFi settlement: soft vs hard pulls under FCRA](https://www.dwt.com/blogs/financial-services-law-advisor/2016/12/sofi-settlement-provides-lessons-for-lenders-marke)
- [CRS Credit API — soft vs hard pull (vendor content)](https://crscreditapi.com/soft-pull-vs-hard-pull-when-legally-required/)
- [Hulm POS pricing (SourceForge listing)](https://sourceforge.net/software/product/Hulm-POS/)
- [HysabOne — POS software Pakistan](https://hysabone.com/pos-software-pakistan/)
- [SoftVirtue — POS systems for retail stores in Pakistan (vendor blog)](https://softvirtue.com/blog/pos-system-retail-stores-pakistan)
- [Next.js 16.0.3 — Progressive Web Apps guide](https://github.com/vercel/next.js/blob/v16.0.3/docs/01-app/02-guides/progressive-web-apps.mdx)
- [Serwist — Next.js configurator mode](https://serwist.pages.dev/docs/next/config)
- [Serwist — Next.js with Turbopack](https://serwist.pages.dev/docs/next/turbo)
- [Serwist — background syncing](https://serwist.pages.dev/docs/serwist/guide/background-syncing)
- Coco theme source: `C:\Users\Admin\Documents\Kashif\Coco\dashboard\theme.css` (local project)
