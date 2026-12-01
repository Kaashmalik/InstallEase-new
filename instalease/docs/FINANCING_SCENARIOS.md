# Financing scenarios: what the system covers

- **Recorded:** 2 December 2026
- **Engine:** `installments-v2` (`src/lib/domain/installments.ts`)
- **Status:** Implemented locally and tested; migrations not applied to any hosted database. Approval stays disabled until `NEXT_PUBLIC_FINANCING_TERMS_APPROVED=true` (FIN-01/02 sign-off).

Each case below names where it is enforced and which test proves it. "Browser" previews use the same engine as the server; the server re-quotes and the database (`create_contract_application`) re-verifies, so a tampered request is refused.

## Worked examples (illustrative prices)

| Case | Inputs | Result | Tests |
|---|---|---|---|
| Ali, Redmi 15C, shop price list | Cash 32,000; 45,000 on 6 months; advance 10,000; 1 guarantor | 35,000 financed: 5,833 × 5 + 5,835 (Rs 1 rounding); markup 13,000 (40.63% of cash) | `financing-scenarios`, `contracts-route`, `contract-form`, DB `FIN …` |
| Same, every tenure | 3/6/9/12 months from the price list | 9,333 · 5,833 · 4,222 · 3,500 per month | `financing-scenarios` |
| Bilal, Honda CD 70, flat 1.5%/month | Cash 165,000; advance 50,000 or 30% (49,500); 6–60 months | 12 months: 11,310 × 11 + 11,290; at signing 55,500 (advance + 2,000 file + 3,500 registration) | `financing-scenarios`, `contracts-route`, `contract-form` |
| Electric scooter, bank-style 2%/month reducing | Cash 280,000; 15% advance; 12 months; 6 post-dated cheques | EMI 22,505 × 11 + 22,507.45; interest 32,062.45; checked against an independent float calculation and the database | `financing-scenarios`, `contracts-route`, DB `REQ …` |
| Fridge, Islamic fixed price | Cash 120,000; 30,000 advance; 25% of cash | 150,000 sale price; 10,000 × 12 | `financing-scenarios` |
| Solar 3 / 5 / 10 kW, shop price list | Cash 540,000 / 820,000 / 1,350,000; 30% minimum advance; 12–24 months from the price list | e.g. 5 kW: 917,200 on 12 months, 995,200 on 24; tenures without a listed price are refused (`PRICE_NOT_LISTED`) | `solar`, `contracts-route`, `contract-form` |
| Solar via partner bank | 25% down; 1.3%/month reducing; 36 or 60 months | EMI shown as an estimate only; contract creation refused (form, route and DB trigger) | `solar`, `contracts-route`, DB `SOLAR …` |
| Solar tubewell, 10 HP submersible + VFD | Cash 1,450,000; 30% advance; 2% flat per month; 12 months; land record; 2 cheques | Charge 243,600; 104,880 × 11 + 104,920 | `tubewell-appliances`, `contracts-route`, `installment-demo` |
| AC pump sold without a VFD | 7.5 HP submersible, no VFD | Blocked: an AC motor needs a VFD to run on panels | `tubewell-appliances`, `contracts-route` |
| Fridge, appliance dealer formula | Cash 91,000; 20% advance; 3.5% flat per month; 6 months | Charge 15,288; 14,680 × 5 + 14,688; no cheques (below Rs 100,000) | `tubewell-appliances` |
| Front-load washer, high-value rule | Cash 145,000; 20% advance; 12 months | Charge 48,720; 13,730 × 11 + 13,690; 2 post-dated cheques required (above Rs 100,000) | `tubewell-appliances`, `contracts-route`, DB `HV …` |
| Bill → system size | Bill Rs 45,000 at Rs 55/unit; 120 units per kW per month | ≈ 818 units → ≈ 6.8 kW → suggests the smallest listed system that covers it (10 kW) | `solar`, `contract-form` |

## Coverage matrix

| Area | Scenario | How it is handled | Status |
|---|---|---|---|
| Pricing | No markup | `zero_charge` | Covered |
| | Fixed markup amount | `fixed_markup` | Covered |
| | Shop price list per tenure (cash → installment price) | `installment_price` + `product_installment_prices` | Covered |
| | % of cash price | `percent_of_cash_price` | Covered |
| | % of remaining balance | `percent_of_balance` | Covered |
| | Flat % per month (common for bikes) | `flat_monthly_percent` | Covered |
| | Bank-style % per month on reducing balance (e.g. 2%) | `reducing_balance_monthly`; exact EMI, falling interest, final installment clears balance | Covered |
| | Islamic / Musawamah (fixed sale price) | `islamic_mode`; reducing-balance pricing refused by a DB constraint | Covered (late-payment charity rules not modelled — see gaps) |
| Advance | Fixed amount (e.g. 50,000) | Advance mode "Rs" | Covered |
| | % of cash price (e.g. 20%, 30%) | Advance mode "% of cash" | Covered |
| | Minimum advance per plan (% and/or amount) | Engine, server and DB refuse below minimum | Covered |
| | Advance covers the whole price | Treated as a cash sale, not a contract | Covered |
| Tenure | 3, 6, 9, 12, 18, 24 … 60 months per plan | `allowed_months`; others refused | Covered |
| | Compare all tenures for one advance | "All options" table, `/api/quotes`, assistant export | Covered |
| | Weekly / every 14 days | Engine supports; plans are monthly-only in the UI | Partial |
| Money | Exact to the paisa, no hidden remainder | Integer paisa; remainder on the final installment | Covered |
| | Round installments to Rs 1 / 5 / 10 / 50 / 100 | Plan `rounding_unit_paisa` | Covered |
| | Markup cap per plan | `max_charge_basis_points`; DB re-check | Covered |
| | File / processing fee (fixed or %) | Due at signing, never financed | Covered |
| | One-time product charges (bike registration, number plate) | `products.one_time_charges`; due at signing | Covered |
| Products | Phones: PTA approved vs non-PTA | `pta_status`; plans may require PTA-approved | Covered |
| | Category-specific plans (mobile, bike, appliance …) | Plan `category` | Covered |
| | Bulk catalogue import | CSV import with per-line validation (Settings → Financing) | Covered |
| Verification | Guarantors (0–3) | Must belong to the customer and shop | Covered |
| | Required documents (CNIC copies, utility bill, income proof …) | Checklist; DB refuses if any is unconfirmed | Covered (document files themselves: PRIV-01 storage) |
| | Post-dated cheques | Count required per plan; DB refuses too few | Covered (cheque numbers/bounces not tracked) |
| Integrity | Double click / retry / lost response | `application_key` idempotency | Covered |
| | Plan edited after quoting | Plan `version`; stale quotes refused | Covered |
| | Tampered browser request | Server re-quote + DB re-verification; direct contract inserts revoked | Covered |
| | Cross-shop access | RLS + checks in the function | Covered |
| Solar | System specs (size, on-grid / hybrid / off-grid, battery, net metering, roof area, typical load) | `products.attributes`, validated in app and DB; settings form and CSV columns | Covered |
| | Size from monthly bill or units | Sizing helper on the application form; assumptions shown, survey decides | Covered (assumptions are defaults, not per-shop settings yet) |
| | Net metering needs three-phase; single-phase → meter upgrade | Site check on the application; note saved in the snapshot | Covered |
| | On-grid without battery stops during load-shedding | Customer note | Covered |
| | Rented house: landlord NOC; bank financing needs ownership | Occupancy recorded; NOC note for shop plans, blocker for bank plans | Covered |
| | Bank financing (3–7 years) | `financed_by = partner_bank`: quote and referral only | Covered (no bank integration) |
| Solar tubewell | Pump HP, motor type (submersible / monoblock / turbine), AC or DC supply, VFD included or not, pump and VFD brand, cable length, rated head | `attributes.tubewell`, validated in app and DB; settings form and CSV columns | Covered |
| | Panel size from pump HP (HP × 0.746 × 1.3) | Sizing helper "Tubewell pump (HP)"; undersized arrays flagged | Covered (factor is a default) |
| | AC motor without VFD | Blocks the application | Covered |
| | Land owned or leased; bank needs ownership | Occupancy recorded (no meter question); lease note; bank blocker | Covered |
| Appliances | Type, capacity, inverter, AC/DC (solar), warranty, inclusions | `attributes.appliance_type` etc.; shown on the form, settings and export | Covered |
| | Dealer formula: 20–25% advance + 3.5–4% per month flat | `flat_monthly_percent` plan | Covered |
| | High-value items (e.g. above Rs 100,000) need post-dated cheques | Plan `high_value_amount` / `high_value_cheques`; form, route and DB trigger | Covered |
| Installment schedule | Rows created when the product is handed over | Contract → active creates every installment from the verified terms (remainder on the last; monthly or every 6 months; month-end dates kept); terms of financed contracts can no longer be edited | Covered |
| Collections | Reminder timing and late fees, monthly vs harvest | Reminders run marks overdue installments and applies the shop's late fee once after a grace period (`apply_late_fees`; waived fees never return). Monthly: 3 and 1 days before, follow-ups 1/3/7/14 days late, 3-day grace. Harvest: 30/7/1 days before ("plan your crop sale"), follow-ups 7/15/30, 15-day grace. Guarantors are told only once overdue. All configurable in Settings → Notifications | Covered |
| Handover video statement | Customer confirms on camera (1–2 min) when the product is handed over; guarantor optional | "Hand over" on approved applications: guided Urdu/English script, in-browser recording (auto-stop at 2 min) or phone-camera upload; private `handover-videos` bucket; contract cannot become active without the customer's statement (DB trigger) | Covered |
| Harvest installments | Tubewell farmers pay after each Rabi/Kharif crop | Plan "Payments: every 6 months"; tenures are numbers of payments; flat rate charged for every month of the term (10 HP, 30% advance, 4 payments: markup Rs 487,200, Rs 375,550 per payment); reducing balance and price lists stay monthly; DB re-derives the charge | Covered |
| Solar operations | Shop's own tariff, generation per kW and pump panel factor | `shop_solar_settings`; Settings → Financing → Solar sizing | Covered |
| | Installation tracking: survey → installed → net metering applied/approved → handover | `solar_installations` + status log; staff page `/shop/installations`; customer sees progress and the shop's note in the portal | Covered |
| Demo | Customer-facing walkthrough | Public `/demo`: category → product → plan → advance slider → tenure, animated quote, balance chart, paperwork and edge cases; runs the real engine on illustrative data | Covered |
| | Urdu and sharing | Urdu toggle (right-to-left) on `/demo`; `/demo?lang=ur` opens in Urdu so shops can send the link on WhatsApp; linked from the sign-in page | Covered |
| Assistant | Grounding data for a chat/voice agent | "Export for assistant (JSON)": product, plan, tenures, requirements, edge-case notes | Covered (no agent built) |

## Known gaps (not implemented)

These need product, finance or legal decisions first (see the [decision register](./PHASE_1_DISCOVERY.md#financial-policy-decision-register)):

1. **Payments and ledger** — collecting installments, allocation, receipts, reversals (PAY-01).
2. **Late payment** — fees, grace periods; for Islamic plans, charity-based late payment instead of penalties (FIN-06).
3. **Early settlement** — rebates or discounts for paying off early (FIN-07).
4. **Returns, repossession, rescheduling and hardship** (FIN-07).
5. **Negotiated discounts** — the cash price must equal the catalogue price today.
6. **PTA tax for non-PTA phones** — only the status is recorded; any tax is the customer's or shop's process.
7. **Cheque register** — cheque numbers, banks and bounces.
8. **Credit checks and affordability policy** — the form shows installment-to-income but makes no decision.
9. **Scheduled collections**: the reminders run is started by the shop; there is no daily scheduled run yet.
10. **Solar warranties and service visits** are not tracked.
11. **Urdu for the signed-in app** (the public demo is translated), multi-branch shops, and the assistant itself.

## External data sources

Public datasets (e.g. Kaggle mobile or EV price sets) and other retailers' catalogues (Qist Bazaar, Atomshop, InstallmentMart) were **not** scraped or copied. Their catalogues belong to those businesses, their terms may forbid automated extraction, and prices change constantly. A shop should load its own price sheet, or a dataset whose licence allows commercial use, through **Settings → Financing → Import CSV**. Demo data uses clearly labelled illustrative prices.

Bank, BNPL and solar financing rules (e.g. "2% per month reducing balance", "15% minimum down payment", "about 33% advance over 12–24 months") are configurable plan parameters, not hard-coded claims about any bank's current terms.
