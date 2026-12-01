/**
 * Contract Application Form Component
 *
 * Walks staff through a real shop deal: customer and guarantor(s) → product
 * (cash price) → the shop's financing plan → advance (amount or % of cash
 * price) → tenure → first due date. Previews every tenure side by side and the
 * full schedule with the same engine the server uses; the server re-quotes and
 * the database re-verifies on submit. Applications are saved as pending.
 *
 * @module components/contracts/ContractApplicationForm
 */

'use client';

import { useState } from 'react';
import { useCustomers } from '@/hooks/use-customers';
import { useGuarantors } from '@/hooks/use-guarantors';
import {
  ApplicationError,
  useCreateApplication,
  useFinancingPlans,
  usePriceList,
  useProducts,
} from '@/hooks/use-financing';
import {
  formatPercent,
  formatPkr,
  minimumAdvance,
  parsePercent,
  parsePkr,
} from '@/lib/domain/installments';
import {
  planLimits,
  planOptions,
  planProductIssues,
  postDatedChequesRequired,
  plansForCategory,
  priceListLookup,
  describePlan,
  PRICING_METHOD_LABELS,
  productDealFields,
  canCreateApplication,
  PARTNER_BANK_NOTICE,
  upfrontFee,
  HARVEST_INTERVAL_MONTHS,
  isHarvestPlan,
  tenureLabel,
  type AdvanceInput,
} from '@/lib/domain/financing-plans';
import { dbMoneyToPaisa } from '@/lib/domain/balances';
import { QUOTE_ERROR_MESSAGES, quoteErrorMessages } from '@/lib/domain/quote-messages';
import {
  isTubewell,
  parseSolarAttributes,
  solarSiteComplete,
  solarSiteNotes,
  type MeterPhase,
  type Occupancy,
  type SolarSite,
} from '@/lib/domain/solar';
import { SolarSizing } from '@/components/contracts/SolarSizing';
import { DEFAULT_SOLAR_SETTINGS, useSolarSettings } from '@/hooks/use-solar-operations';
import { productSpecs } from '@/lib/domain/product-specs';
import { financingTermsApproved } from '@/lib/feature-flags';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';

interface ContractApplicationFormProps {
  onSuccess?: () => void;
}

type AdvanceMode = 'amount' | 'percent';

function parseAdvance(mode: AdvanceMode, value: string): AdvanceInput | null {
  if (mode === 'amount') {
    const amount = parsePkr(value);
    return amount === null ? null : { mode, amount };
  }
  const basisPoints = parsePercent(value);
  return basisPoints === null || basisPoints > 10_000 ? null : { mode, basisPoints };
}

export function ContractApplicationForm({ onSuccess }: ContractApplicationFormProps) {
  const [customerId, setCustomerId] = useState('');
  const [guarantorIds, setGuarantorIds] = useState<string[]>([]);
  const [productId, setProductId] = useState('');
  const [planId, setPlanId] = useState('');
  const [advanceMode, setAdvanceMode] = useState<AdvanceMode>('amount');
  const [advanceValue, setAdvanceValue] = useState('');
  const [months, setMonths] = useState<number | null>(null);
  const [firstDueDate, setFirstDueDate] = useState('');
  const [documentsCollected, setDocumentsCollected] = useState<string[]>([]);
  const [postDatedCheques, setPostDatedCheques] = useState('0');
  const [site, setSite] = useState<SolarSite>({ meterPhase: 'unknown', occupancy: 'unknown' });
  const [submitError, setSubmitError] = useState<string | null>(null);
  // One key per application: a retried or double-clicked submit is not duplicated.
  const [applicationKey, setApplicationKey] = useState(() => crypto.randomUUID());

  const { data: customers } = useCustomers();
  const { data: guarantors } = useGuarantors(customerId || null);
  const { data: products = [] } = useProducts();
  const { data: plans = [] } = useFinancingPlans();
  const { data: solarSettings = DEFAULT_SOLAR_SETTINGS } = useSolarSettings();
  const { data: prices = [] } = usePriceList();
  const createApplication = useCreateApplication();

  const activeProducts = products.filter((product) => product.is_active);
  const product = activeProducts.find((p) => p.product_id === productId);
  const availablePlans = product ? plansForCategory(plans, product.category) : [];
  const plan = availablePlans.find((p) => p.plan_id === planId);
  const harvest = !!plan && isHarvestPlan(plan);
  const productFields = product ? productDealFields(product) : null;
  const cashPrice = productFields?.cashPrice ?? null;
  const advance = parseAdvance(advanceMode, advanceValue);
  const productIssues = plan && product ? planProductIssues(plan, product) : [];

  const options = plan && productFields && advance && firstDueDate && productIssues.length === 0
    ? planOptions(plan, { ...productFields, advance, firstDueDate }, (m) => priceListLookup(prices, productId, m))
    : [];
  const selected = options.find((option) => option.installmentCount === months);
  const quote = selected?.result.ok ? selected.result.quote : null;
  const guarantorsRequired = plan?.guarantors_required ?? 0;
  const chequesRequired = plan && product ? postDatedChequesRequired(plan, dbMoneyToPaisa(product.cash_price)) : plan?.post_dated_cheques_required ?? 0;
  const chequeCount = /^\d{1,2}$/.test(postDatedCheques) ? Number(postDatedCheques) : 0;
  const missingDocuments = plan ? plan.documents_required.filter((doc) => !documentsCollected.includes(doc)) : [];
  const customer = customers?.find((c) => c.customer_id === customerId);

  const toggleGuarantor = (id: string, checked: boolean) =>
    setGuarantorIds((current) => (checked ? [...current, id] : current.filter((g) => g !== id)));
  const toggleDocument = (doc: string, checked: boolean) =>
    setDocumentsCollected((current) => (checked ? [...current, doc] : current.filter((d) => d !== doc)));

  // Solar: specs, site questions and eligibility.
  const solarSpecs = product?.category === 'solar' ? parseSolarAttributes(product.attributes) : null;
  const tubewell = !!solarSpecs && isTubewell(solarSpecs);
  const siteKnown = !!solarSpecs && solarSiteComplete(solarSpecs, site);
  const solarCheck = solarSpecs && plan
    ? solarSiteNotes(solarSpecs, site, { bankFinanced: plan.financed_by === 'partner_bank', pumpOversize: solarSettings.pumpOversize })
    : null;
  const partnerBank = !!plan && !canCreateApplication(plan);

  const verificationComplete = guarantorIds.length >= guarantorsRequired &&
    missingDocuments.length === 0 && chequeCount >= chequesRequired &&
    (!solarSpecs || (siteKnown && solarCheck?.blockers.length === 0));
  const canSubmit = !!customerId && !!quote && !!plan && !!months && !partnerBank &&
    verificationComplete && !createApplication.isPending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || !plan || !months) return;
    setSubmitError(null);
    try {
      await createApplication.mutateAsync({
        applicationKey,
        customerId,
        guarantorIds,
        planId: plan.plan_id,
        productId,
        advance: { mode: advanceMode, value: advanceValue },
        months,
        firstDueDate,
        verification: { documentsCollected, postDatedCheques: chequeCount },
        ...(solarSpecs ? { site } : {}),
      });
      setApplicationKey(crypto.randomUUID());
      onSuccess?.();
    } catch (error) {
      setSubmitError(error instanceof ApplicationError
        ? [error.message, ...error.errors.map((e) => QUOTE_ERROR_MESSAGES[e.code])].join(' ')
        : 'The application could not be created. Please try again.');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {!financingTermsApproved && (
        <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Financing terms are awaiting finance/legal sign-off. Applications are saved as pending and
          cannot be approved yet.
        </p>
      )}

      {/* 1. Customer and guarantors */}
      <div className="space-y-2">
        <Label htmlFor="customer_id">Customer <span className="text-destructive">*</span></Label>
        <Select
          value={customerId}
          onValueChange={(value) => { setCustomerId(value); setGuarantorIds([]); setSubmitError(null); }}
        >
          <SelectTrigger id="customer_id"><SelectValue placeholder="Select a customer" /></SelectTrigger>
          <SelectContent>
            {customers?.map((c) => (
              <SelectItem key={c.customer_id} value={c.customer_id}>
                {c.full_name} - ID ending {c.cnic_number.slice(-4)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {customerId && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            Guarantors{guarantorsRequired > 0 ? ` (${guarantorsRequired} required)` : ' (optional)'}
          </legend>
          {guarantors && guarantors.length > 0 ? guarantors.map((g) => (
            <label key={g.guarantor_id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={guarantorIds.includes(g.guarantor_id)}
                onChange={(event) => toggleGuarantor(g.guarantor_id, event.target.checked)}
              />
              {g.full_name} - {g.relationship_to_customer || 'Guarantor'}
            </label>
          )) : (
            <p className="text-sm text-muted-foreground">No guarantors on file for this customer.</p>
          )}
        </fieldset>
      )}

      {/* 2. Product and plan */}
      <SolarSizing
        products={activeProducts}
        settings={solarSettings}
        onSelect={(id) => { setProductId(id); setPlanId(''); setMonths(null); setSubmitError(null); }}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="product_id">Product <span className="text-destructive">*</span></Label>
          <Select
            value={productId}
            onValueChange={(value) => { setProductId(value); setPlanId(''); setMonths(null); setSubmitError(null); }}
          >
            <SelectTrigger id="product_id"><SelectValue placeholder="Select a product" /></SelectTrigger>
            <SelectContent>
              {activeProducts.map((p) => (
                <SelectItem key={p.product_id} value={p.product_id}>
                  {p.name} - {formatPkr(dbMoneyToPaisa(p.cash_price))} cash
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {activeProducts.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No products yet. Add them under Settings → Financing.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="plan_id">Financing Plan <span className="text-destructive">*</span></Label>
          <Select
            value={planId}
            onValueChange={(value) => { setPlanId(value); setMonths(null); setSubmitError(null); }}
            disabled={!product}
          >
            <SelectTrigger id="plan_id"><SelectValue placeholder="Select a plan" /></SelectTrigger>
            <SelectContent>
              {availablePlans.map((p) => (
                <SelectItem key={p.plan_id} value={p.plan_id}>{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {product && availablePlans.length === 0 && (
            <p className="text-sm text-muted-foreground">No active plan covers this product category.</p>
          )}
        </div>
      </div>

      {plan && cashPrice !== null && (
        <div className="rounded-md border p-3 text-sm space-y-1">
          <p><span className="font-medium">{PRICING_METHOD_LABELS[plan.pricing_method]}:</span> {describePlan(plan)}</p>
          <p>
            Minimum advance {formatPkr(minimumAdvance(cashPrice, planLimits(plan)))}
            {plan.min_advance_basis_points > 0 && ` (${formatPercent(plan.min_advance_basis_points)} of cash price)`}
            {upfrontFee(plan, cashPrice) > 0 && ` · File/processing fee ${formatPkr(upfrontFee(plan, cashPrice))}`}
          </p>
          {product && productFields && productFields.oneTimeCharges > 0 && (
            <p>
              {product.one_time_charges_label || 'One-time charges'}: {formatPkr(productFields.oneTimeCharges)} at
              signing (not financed)
            </p>
          )}
          {plan.islamic_mode && (
            <p>Islamic plan: the sale price is fixed when the agreement is signed.</p>
          )}
          {product && (() => {
            const specs = productSpecs(product);
            if (!specs.description) return null;
            return (
              <p>
                {product.category === 'mobile' ? specs.description : `${solarSpecs ? 'System' : 'Item'}: ${specs.description}`}
                {specs.notes.map((note) => ` · ${note}`).join('')}
              </p>
            );
          })()}
        </div>
      )}

      {partnerBank && (
        <p role="note" className="rounded-md border border-blue-300 bg-blue-50 p-3 text-sm text-blue-900">
          {PARTNER_BANK_NOTICE}
        </p>
      )}

      {solarSpecs && (
        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">{tubewell ? 'Tubewell site' : 'Solar site'}</legend>
          <div className="grid gap-3 md:grid-cols-2">
            {!tubewell && <div className="space-y-1">
              <Label htmlFor="meter_phase">Electricity meter</Label>
              <select
                id="meter_phase"
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={site.meterPhase}
                onChange={(event) => setSite({ ...site, meterPhase: event.target.value as MeterPhase })}
              >
                <option value="unknown">Not checked yet</option>
                <option value="single">Single-phase</option>
                <option value="three">Three-phase</option>
              </select>
            </div>}
            <div className="space-y-1">
              <Label htmlFor="occupancy">{tubewell ? 'Land' : 'Property'}</Label>
              <select
                id="occupancy"
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={site.occupancy}
                onChange={(event) => setSite({ ...site, occupancy: event.target.value as Occupancy })}
              >
                <option value="unknown">Not checked yet</option>
                <option value="owner">Owned by the customer</option>
                <option value="tenant">{tubewell ? 'Leased' : 'Rented'}</option>
              </select>
            </div>
          </div>
          {solarCheck && (solarCheck.blockers.length > 0 || solarCheck.notes.length > 0) && (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {solarCheck.blockers.map((text) => <li key={text} className="text-destructive">{text}</li>)}
              {solarCheck.notes.map((text) => <li key={text}>{text}</li>)}
            </ul>
          )}
        </fieldset>
      )}

      {productIssues.length > 0 && (
        <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">
          {productIssues.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>
      )}

      {plan && (plan.documents_required.length > 0 || chequesRequired > 0) && (
        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Verification checklist</legend>
          {plan.documents_required.map((doc) => (
            <label key={doc} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={documentsCollected.includes(doc)}
                onChange={(event) => toggleDocument(doc, event.target.checked)}
              />
              {doc} collected and checked
            </label>
          ))}
          {chequesRequired > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <Label htmlFor="post_dated_cheques">Post-dated cheques received ({chequesRequired} required)</Label>
              <Input
                id="post_dated_cheques"
                className="w-20"
                inputMode="numeric"
                value={postDatedCheques}
                onChange={(event) => setPostDatedCheques(event.target.value)}
              />
            </div>
          )}
        </fieldset>
      )}

      {/* 3. Advance, tenure, first due date */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="advance_value">Advance <span className="text-destructive">*</span></Label>
          <div className="flex gap-2">
            <Select value={advanceMode} onValueChange={(value) => setAdvanceMode(value as AdvanceMode)}>
              <SelectTrigger id="advance_mode" aria-label="Advance type" className="w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="amount">Rs</SelectItem>
                <SelectItem value="percent">% of cash</SelectItem>
              </SelectContent>
            </Select>
            <Input
              id="advance_value"
              inputMode="decimal"
              value={advanceValue}
              onChange={(event) => setAdvanceValue(event.target.value)}
              placeholder={advanceMode === 'amount' ? '10000' : '30'}
              aria-invalid={advanceValue !== '' && !advance}
            />
          </div>
          {advance?.mode === 'percent' && quote && (
            <p className="text-xs text-muted-foreground">= {formatPkr(quote.input.downPayment)}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="months">Tenure <span className="text-destructive">*</span></Label>
          <Select
            value={months ? String(months) : ''}
            onValueChange={(value) => setMonths(Number(value))}
            disabled={!plan}
          >
            <SelectTrigger id="months"><SelectValue placeholder="Months" /></SelectTrigger>
            <SelectContent>
              {[...(plan?.allowed_months ?? [])].sort((a, b) => a - b).map((m) => (
                <SelectItem key={m} value={String(m)}>{tenureLabel(plan ?? {}, m)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="first_due_date">First Due Date <span className="text-destructive">*</span></Label>
          <Input
            id="first_due_date"
            type="date"
            value={firstDueDate}
            onChange={(event) => setFirstDueDate(event.target.value)}
          />
        </div>
      </div>

      {/* All tenures side by side */}
      {options.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>All options</CardTitle>
            <CardDescription>Same product and advance, every tenure this plan offers</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-3">Tenure</th>
                  <th className="py-1 pr-3">{harvest ? 'Per payment' : 'Monthly'}</th>
                  <th className="py-1 pr-3">Total on installments</th>
                  <th className="py-1 pr-3">Markup</th>
                  <th className="py-1"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {options.map(({ installmentCount, result }) => (
                  <tr key={installmentCount} className={installmentCount === months ? 'bg-muted' : ''}>
                    <td className="py-1 pr-3">{tenureLabel(plan ?? {}, installmentCount)}</td>
                    {result.ok ? (
                      <>
                        <td className="py-1 pr-3">
                          {formatPkr(result.quote.regularInstallment)}
                          {result.quote.finalInstallment !== result.quote.regularInstallment &&
                            ` (last ${formatPkr(result.quote.finalInstallment)})`}
                        </td>
                        <td className="py-1 pr-3">{formatPkr(result.quote.installmentPrice)}</td>
                        <td className="py-1 pr-3">{formatPkr(result.quote.charge)}</td>
                        <td className="py-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Choose ${tenureLabel(plan ?? {}, installmentCount)}`}
                            onClick={() => setMonths(installmentCount)}
                          >
                            Choose
                          </Button>
                        </td>
                      </>
                    ) : (
                      <td className="py-1 text-destructive" colSpan={4}>{quoteErrorMessages(result).join(' ')}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {selected && !selected.result.ok && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
          {quoteErrorMessages(selected.result).map((message) => <li key={message}>{message}</li>)}
        </ul>
      )}

      {quote && (
        <Card>
          <CardHeader>
            <CardTitle>Payment Plan Preview</CardTitle>
            <CardDescription>Quote {quote.calculationVersion}; exact to the paisa. The server re-checks on submit.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Cash price" value={formatPkr(quote.input.cashPrice)} />
            <Row label="Advance" value={formatPkr(quote.input.downPayment)} />
            <Row label="Remaining balance" value={formatPkr(quote.principal)} />
            <Row label={`Markup (${formatPercent(quote.chargeBasisPointsOfCashPrice)} of cash price)`} value={formatPkr(quote.charge)} />
            <Row label="Total on installments" value={formatPkr(quote.installmentPrice)} />
            {quote.upfrontFee > 0 && <Row label="File/processing fee" value={formatPkr(quote.upfrontFee)} />}
            <Row label="Due at signing" value={formatPkr(quote.dueAtSigning)} strong />
            <Row label={harvest ? 'Each harvest payment (every 6 months)' : 'Monthly installment'} value={formatPkr(quote.regularInstallment)} strong />
            <Row label="Final installment" value={formatPkr(quote.finalInstallment)} />
            <Row
              label={harvest ? 'Installment-to-income (monthly equivalent)' : 'Installment-to-income'}
              value={customer?.monthly_income
                ? `${((quote.regularInstallment / 100 / (harvest ? HARVEST_INTERVAL_MONTHS : 1) / customer.monthly_income) * 100).toFixed(1)}%`
                : 'Not assessed (no income on file)'}
            />

            <div className="overflow-x-auto pt-2">
              <table className="w-full text-xs">
                <caption className="text-left font-medium pb-1">Schedule</caption>
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="pr-2">#</th><th className="pr-2">Due</th><th className="pr-2">Amount</th>
                    <th className="pr-2">Principal</th><th className="pr-2">Markup</th><th>Balance after</th>
                  </tr>
                </thead>
                <tbody>
                  {quote.schedule.map((row) => (
                    <tr key={row.number}>
                      <td className="pr-2">{row.number}</td>
                      <td className="pr-2">{row.dueDate}</td>
                      <td className="pr-2">{formatPkr(row.amount)}</td>
                      <td className="pr-2">{formatPkr(row.principalPortion)}</td>
                      <td className="pr-2">{formatPkr(row.chargePortion)}</td>
                      <td>{formatPkr(row.balanceAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {quote && !verificationComplete && (
        <p className="text-sm text-destructive">
          Complete verification to continue: {guarantorsRequired} guarantor(s), every listed document
          {chequesRequired > 0 ? `, ${chequesRequired} post-dated cheque(s)` : ''}
          {solarSpecs ? ', and the solar site (meter and property)' : ''}.
        </p>
      )}
      {submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}

      <div className="flex justify-end gap-2 pt-4">
        <Button type="submit" disabled={!canSubmit}>
          {createApplication.isPending ? (
            <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating...</>
          ) : (
            'Create Application'
          )}
        </Button>
      </div>
    </form>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span>{label}</span>
      <span className={strong ? 'font-semibold' : 'font-medium'}>{value}</span>
    </div>
  );
}
