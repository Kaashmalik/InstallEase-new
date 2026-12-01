# Database

| Path | Purpose |
|---|---|
| `migrations/` | Canonical, timestamped, non-destructive migrations applied by the Supabase CLI. |
| `legacy-sql/` | Historical scripts kept for reference. **Never run them against a real database**: `000_drop_all.sql` and `COMPLETE_SCHEMA_V2.sql` drop data. |
| `tests/phase1_security.test.sql` | Security acceptance tests. They run in one transaction that is rolled back. |
| `tests/local/` | Runs the legacy schema, migrations and tests on a throwaway local PostgreSQL. |
| `functions/` | Edge functions (Deno). |
| `inspection/phase1_inventory.sql` | Read-only metadata inventory for an explicitly authorized staging project; not a migration or release test. |

**Current boundary, 30 November 2026:** the migration directory is a hardening change for an existing V2-compatible database, not a fresh-project bootstrap. Do not run `supabase db push` on an empty or unknown schema. See [Phase 1 discovery](../docs/PHASE_1_DISCOVERY.md) for the required staging evidence and unresolved application/schema mismatches.

## Applying migrations (staging first)

1. **Back up** the target project (database and storage).
2. **Capture the deployed schema** as the baseline:
   `supabase link --project-ref <staging-ref>` then `supabase db pull`.
   Compare the generated baseline with `legacy-sql/COMPLETE_SCHEMA_V2.sql` + `SCHEMA_V2_ADDITIONS.sql`.
   If they differ (different policy names, missing tables, older RPC signatures), adjust the migration before continuing.
3. **Rehearse locally** in a disposable database. Docker is required for `bash supabase/tests/local/run-local.sh`. The alternative PGlite runner requires separate approval to install its optional dependency:
   `npm install --no-save @electric-sql/pglite && node supabase/tests/local/run-pglite.mjs`
   (or `bash supabase/tests/local/run-local.sh` with Docker).
4. **Apply to staging**: `supabase db push`.
5. **Verify staging**: `psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase1_security.test.sql`.
6. Smoke-test sign-up, login, the shop and super-admin pages. Production changes require separate approval, a reviewed recovery plan, and passing release gates before repeating the applicable steps.

Each migration runs in a transaction, so a failure leaves the database unchanged. Rolling back an applied migration means re-applying the previous function and policy definitions from the baseline; no data is changed.

## `20261130120000_phase1_security_hardening.sql`

| Finding | Change |
|---|---|
| F02 | Guard triggers: only super admins (never on themselves) or trusted server functions change `role`, `shop_id`, `is_active`. `super_admin` is granted only by an operator. Shop owners cannot change plan, limits or status. |
| F03/F04 | Removes anonymous `EXECUTE` on all public functions. Signed-in users can no longer call `create_user_profile`, `setup_admin_user` or the legacy overloads. Legacy helpers answer only about the caller. `search_path` is pinned on `SECURITY DEFINER` functions. |
| F05 | Replaces `FOR ALL` tenant policies with per-operation, per-role policies. Payments are append-only, contracts start `pending`, only credit roles decide, and customers see only their own records. Inactive users lose access. |
| §10.2 | Triggers keep guarantor, contract, installment and payment references inside one shop. |

Verified locally: the legacy schema passes 17/42 checks; after the migration it passes 42/42.

## `20261201120000_notification_credentials_write_only.sql`

Revokes table-level `SELECT` on `notification_settings` and re-grants only non-secret columns to `authenticated`, so WhatsApp/SMS API keys can be written but never read back by a browser session. `notification_credentials_status(shop_id)` returns configured/not-configured flags to shop admins and owners only. Columns added to the table later stay unreadable until granted explicitly. Interim control: keys should move to server-only storage read by a trusted sender before messaging is enabled.

Verified locally (PGlite, 1 December 2026): with both migrations the suite passes 50/50; on the legacy schema 6 of the 8 new credential checks fail as expected.

## `20261201130000_notification_credentials_store.sql`

Moves provider keys into `notification_credentials`, which has no privileges for `anon`/`authenticated` (read/write only by `service_role`). Shop admins/owners set or clear a key with `set_notification_credential(shop_id, channel, secret)`; blank/NULL clears it. Existing keys are copied, the legacy `*_api_key` columns are cleared, and a `CHECK` keeps them empty (drop the columns in a later migration once staging is verified). A server-side sender must read keys with the service role; nothing sends messages yet.

Verified locally: suite 56/56 after migrations; a separate PGlite run confirmed a pre-existing key is copied and the legacy columns are cleared.

## `20261201140000_customer_account_links.sql` (PORTAL-01 / F13)

Adds `customer_accounts`: a customer login sees a customer record (and its contracts, installments and payments) only through an active link. Shop `admin`, `shop_owner` and `credit_manager` create links with `link_customer_account(customer_id, email)` (the email must belong to an active `customer` login) and remove them with `revoke_customer_account(link_id)`; API roles cannot write the table directly. Each customer record has at most one active login. Existing `customer_id = user_id` matches are backfilled as `legacy_id_match` so current portal users keep access; staff should review and revoke any that are not genuine.

Verified locally: suite 69/69 after migrations (13 new portal checks); a separate PGlite run confirmed the legacy backfill.

## `20261201150000_private_documents.sql` (PRIV-01 / F14)

Makes `customer-documents`, `guarantor-signatures` and `payment-slips` private (with size and MIME limits); `avatars` stays public. New objects go under a tenant folder (`{shop_id}/…` for documents and signatures, `{user_id}/…` for slips). Shop staff upload and read only their shop's folder; applicants read and upload only their own slips; super admins read all slips. No API updates or deletes. Older objects stored without a tenant folder stay readable only by staff of the shop whose customer/guarantor row references them. The app stores object paths and shows 5-minute signed URLs (`src/lib/supabase/documents.ts`), still accepting older public-URL values.

**Before applying:** existing `payment_slips.slip_image_url` values are public URLs for a bucket that was already private, so they likely never displayed; the viewer now signs them. Moving legacy objects into tenant folders is an operator task with the Storage API.

Verified locally: suite 84/84 after migrations (15 new storage checks).

## `20261202120000_financing_catalog.sql` (FIN-02)

Adds the shop catalogue (`products`, `product_installment_prices`), versioned `financing_plans` (pricing method, tenures, minimum advance, fees, markup cap, rounding, guarantors, documents) and `contract_guarantors`. Owners/admins edit; staff read; customers and other shops see nothing; products and plans are deactivated, never deleted.

**Direct `INSERT` on `contracts` is revoked.** Applications are created only through `create_contract_application(jsonb)`, which re-verifies the server quote against the plan (version, tenure, minimum advance, charge per method and cap, price list, fee, rounding and totals, guarantors, first due date) and is idempotent per `application_key`. Contracts now store the plan version, charge, fee, final installment, first due date and the quote snapshot.

Verified locally: suite 108/108 after migrations (24 new FIN checks).

## Demo data: `seed/demo_ayan_mobile.sql`

Synthetic "Ayan Mobile" shop with illustrative prices: Redmi 15C (cash 32,000; 45,000 over 6 months; 10,000 advance; PTA approved), a non-PTA phone, Honda CD 70 (cash 165,000; 1.5% flat per month; 20% minimum advance; 6-60 months; registration charges; 1 post-dated cheque), an electric scooter on a bank-style 2% reducing-balance plan, appliance, 0% and Islamic fixed-price plans, 3/5/10 kW solar systems with a vendor price list and a partner-bank plan (quote only), four solar tubewells (DC, monoblock, submersible, and an AC pump without VFD), four appliances on a 3.5%/month dealer plan with 2 cheques above Rs 100,000, two customers, guarantors and two pending applications. Staging/demo only, never production. Re-runnable.

## `20261202130000_financing_requirements.sql`

Adds `reducing_balance_monthly` pricing (schedule re-derived by `app_reducing_schedule`), product PTA status and one-time charges (due at signing, never financed), plan post-dated-cheque counts, PTA-only plans and Islamic mode (no reducing-balance pricing), and records the verification checklist on contracts. `create_contract_application` refuses applications whose documents or cheques are not all confirmed. Verified locally: suite 119/119 after migrations (11 new checks).

## `20261202140000_solar_financing.sql`

Adds the `solar` category, validated `products.attributes` (solar products must state size and system type), and `financing_plans.financed_by` (`shop` or `partner_bank`, included in plan versioning). A trigger refuses contracts on partner-bank plans: those are quotes and referrals only. Verified locally: suite 125/125 after migrations; demo seed loads twice without error.

## `20261202150000_tubewell_appliances.sql`

Solar tubewell specs (`attributes.application = 'tubewell'` with pump HP, motor type and AC/DC supply), optional appliance types, and the plan high-value rule (`high_value_amount`, `high_value_cheques`, included in plan versioning). A contract trigger refuses high-value items without the required post-dated cheques, covering the existing RPC. Verified locally: suite 132/132 after migrations; demo seed loads twice without error.

## `20261202160000_solar_operations.sql`

`shop_solar_settings` (per-shop tariff, units per kW per month and tubewell panel factor; staff read, owners write) and `solar_installations` with a status log (`solar_installation_events`). Status needs its date, dates must be in order, closed installations never reopen, and the shop is taken from the contract. Staff read/update their shop's installations; linked customers read their own; the log is staff-only. Verified locally: suite 147/147 after migrations.

## `20261202170000_harvest_installments.sql`

`financing_plans.payment_interval_months` (1 or 6) and `contracts.payment_interval_months`. Harvest plans list the number of payments in `allowed_months`, may not use reducing-balance or price-list pricing, and charge `flat_monthly_percent` for every month of the term (rate × payments × 6). `create_contract_application` is redefined to re-derive that charge and record the interval; the interval is part of the plan version. Verified locally: suite 155/155 after migrations; demo seed loads twice (11 plans).

## `20261202180000_handover_videos.sql`

Private `handover-videos` bucket (50 MB, WebM/MP4/MOV; staff of the shop in the first path segment may read and upload, nobody may update or delete through the API) and insert-only `contract_videos` (customer or guarantor statement, 30–150 seconds). The shop is taken from the contract, the object must be in that shop's folder, and a guarantor must be on the contract. A financed contract (`plan_id` set) cannot move to `active` until the customer's statement exists. Verified locally: suite 167/167 after migrations.

## `20261202190000_harvest_collections.sql`

`notification_settings` gains `late_fee_grace_days` and a harvest schedule (`harvest_reminder_days_before` default 30/7/1, `harvest_reminder_days_after` 7/15/30, `harvest_grace_days` 15), range-checked. `apply_late_fees(shop)` (owners, credit managers, admins) marks open installments past due as overdue and applies `late_fee_percentage` once per installment after the grace for that contract's interval; it never re-applies a fee recorded in `late_fees` (including waived ones) and logs each fee there. Verified locally: suite 176/176 after migrations.

## `20261202200000_installment_schedule.sql`

When a financed contract (`plan_id` set) becomes `active`, `contracts_generate_schedule` inserts its installments from the verified terms (`total_months` payments, `final_installment` last, from `first_due_date` every `payment_interval_months` months; `app_schedule_date` matches the engine's month-end rule) unless rows already exist. `contracts_terms_fixed` blocks changes to the verified terms of financed contracts; status and signature fields stay editable. Verified locally: suite 185/185 after migrations.
