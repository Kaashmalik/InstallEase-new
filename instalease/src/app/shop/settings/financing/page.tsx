'use client';

/**
 * Shop financing settings: product catalogue (cash prices), installment price
 * lists, and financing plans (pricing method, tenures, advance, fees, caps,
 * guarantors, documents). Owners and admins edit; other staff can view.
 * The database enforces the same permissions (RLS).
 */

import { useState } from 'react';
import { useAuthStore } from '@/store/auth-store';
import {
  useFinancingPlans,
  useImportCatalog,
  usePriceList,
  useProducts,
  useSaveCatalogue,
} from '@/hooks/use-financing';
import {
  buildAgentCatalog,
  CATALOG_CSV_TEMPLATE,
  parseCatalogCsv,
  type ImportResult,
} from '@/lib/domain/catalog-io';
import {
  describePlan,
  HARVEST_INTERVAL_MONTHS,
  HARVEST_METHODS,
  isHarvestPlan,
  PRICING_METHOD_LABELS,
  PRODUCT_CATEGORIES,
  PTA_LABELS,
  type Financier,
  type FinancingPlan,
  type ProductCategory,
  type PtaStatus,
} from '@/lib/domain/financing-plans';
import {
  FINANCING_METHODS,
  formatPercent,
  formatPkr,
  parsePercent,
  parsePkr,
  RATE_METHODS,
  ROUNDING_UNITS,
  type FinancingMethod,
} from '@/lib/domain/installments';
import { dbMoneyToPaisa } from '@/lib/domain/balances';
import {
  parseSolarAttributes,
  PUMP_MOTOR_LABELS,
  PUMP_MOTOR_TYPES,
  SOLAR_SYSTEM_TYPES,
  SOLAR_TYPE_LABELS,
} from '@/lib/domain/solar';
import { APPLIANCE_TYPE_LABELS, APPLIANCE_TYPES, parseApplianceAttributes } from '@/lib/domain/appliances';
import { productSpecs } from '@/lib/domain/product-specs';
import { SolarSettingsCard } from '@/components/solar/SolarSettingsCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const MANAGER_ROLES = new Set(['admin', 'shop_owner']);
const COMMON_TENURES = [3, 6, 9, 12, 18, 24, 36, 48, 60];
/** Harvest plans: number of 6-monthly payments (1 to 5 years). */
const HARVEST_PAYMENTS = [2, 3, 4, 6, 8, 10];
const selectClass = 'h-9 w-full rounded-md border bg-transparent px-3 text-sm';
const rupees = (paisa: number) => paisa / 100;
const roundingLabel = (unit: number) => (unit === 1 ? 'Exact (paisa)' : `Rs ${unit / 100}`);

export default function FinancingSettingsPage() {
  const role = useAuthStore((state) => state.profile?.role);
  const canManage = !!role && MANAGER_ROLES.has(role);
  const { data: products = [] } = useProducts();
  const { data: plans = [] } = useFinancingPlans();
  const { data: prices = [] } = usePriceList();
  const save = useSaveCatalogue();
  const [message, setMessage] = useState<string | null>(null);

  const run = async (change: Parameters<typeof save.mutateAsync>[0], done: string) => {
    setMessage(null);
    try {
      await save.mutateAsync(change);
      setMessage(done);
      return true;
    } catch (error) {
      console.error('Financing settings save failed', error);
      setMessage('Could not save. Check the values and your permissions.');
      return false;
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-bold">Financing</h1>
        <p className="text-muted-foreground">
          Products, installment price lists and financing plans used when quoting customers.
          {!canManage && ' Only shop owners and admins can change these.'}
        </p>
      </div>
      {message && <p role="status" className="text-sm">{message}</p>}

      <ProductsCard products={products} canManage={canManage} onSave={run} />
      <PriceListCard products={products} prices={prices} canManage={canManage} onSave={run} />
      <PlansCard plans={plans} canManage={canManage} onSave={run} />
      <SolarSettingsCard canManage={canManage} />
      <ImportExportCard products={products} plans={plans} prices={prices} canManage={canManage} />
    </div>
  );
}

type SaveFn = (change: Parameters<ReturnType<typeof useSaveCatalogue>['mutateAsync']>[0], done: string) => Promise<boolean>;

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

function ProductsCard({ products, canManage, onSave }: {
  products: ReturnType<typeof useProducts>['data'] & object;
  canManage: boolean;
  onSave: SaveFn;
}) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<ProductCategory>('mobile');
  const [price, setPrice] = useState('');
  const [pta, setPta] = useState<PtaStatus>('approved');
  const [charges, setCharges] = useState('0');
  const [chargesLabel, setChargesLabel] = useState('');
  const [solar, setSolar] = useState({
    size: '', type: 'hybrid', netMetering: false, battery: true, roof: '', load: '',
    application: 'home', hp: '', motorType: 'submersible', supply: 'ac', vfd: true,
    pumpBrand: '', vfdBrand: '', cable: '', head: '',
  });
  const [appliance, setAppliance] = useState({
    type: '', capacity: '', inverter: false, acDc: false, warranty: '', notes: '',
  });
  const cashPrice = parsePkr(price);
  const oneTimeCharges = parsePkr(charges);
  const isPump = solar.application === 'tubewell';
  const solarSpecs = category === 'solar'
    ? parseSolarAttributes({
      system_size_kw: solar.size === '' ? NaN : Number(solar.size),
      system_type: isPump ? 'off_grid' : solar.type,
      net_metering_included: !isPump && solar.netMetering,
      battery_included: !isPump && solar.battery,
      roof_area_sqft: isPump ? '' : solar.roof,
      ideal_load: isPump ? '' : solar.load,
      application: solar.application,
      tubewell: isPump ? {
        pump_hp: solar.hp === '' ? NaN : Number(solar.hp), motor_type: solar.motorType, motor_supply: solar.supply,
        vfd_included: solar.supply === 'ac' && solar.vfd, pump_brand: solar.pumpBrand, vfd_brand: solar.vfdBrand,
        cable_meters: solar.cable, max_head_ft: solar.head,
      } : undefined,
    })
    : null;
  const applianceSpecs = category === 'appliance' && appliance.type
    ? parseApplianceAttributes({
      appliance_type: appliance.type, capacity: appliance.capacity, inverter: appliance.inverter,
      ac_dc: appliance.acDc, warranty: appliance.warranty, notes: appliance.notes,
    })
    : null;
  const valid = !!cashPrice && name.trim().length >= 2 && oneTimeCharges !== null &&
    (category !== 'solar' || !!solarSpecs);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || !cashPrice || oneTimeCharges === null) return;
    const ok = await onSave({
      table: 'products',
      row: {
        name: name.trim(),
        brand: brand.trim() || null,
        category,
        cash_price: rupees(cashPrice),
        pta_status: category === 'mobile' ? pta : 'not_applicable',
        one_time_charges: rupees(oneTimeCharges),
        one_time_charges_label: oneTimeCharges > 0 ? chargesLabel.trim() || null : null,
        attributes: solarSpecs ? { ...solarSpecs } : applianceSpecs ? { ...applianceSpecs } : {},
        is_active: true,
      },
    }, 'Product added.');
    if (ok) { setName(''); setBrand(''); setPrice(''); setCharges('0'); setChargesLabel(''); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Products</CardTitle>
        <CardDescription>Models you sell and their cash prices.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3">Product</th><th className="py-1 pr-3">Category</th>
              <th className="py-1 pr-3">Cash price</th><th className="py-1 pr-3">Details</th>
              <th className="py-1 pr-3">Status</th><th />
            </tr></thead>
            <tbody>
              {products.map((product) => (
                <tr key={product.product_id}>
                  <td className="py-1 pr-3">{product.name}{product.brand ? ` (${product.brand})` : ''}</td>
                  <td className="py-1 pr-3 capitalize">{product.category}</td>
                  <td className="py-1 pr-3">{formatPkr(dbMoneyToPaisa(product.cash_price))}</td>
                  <td className="py-1 pr-3 text-xs">
                    {(() => {
                      const specs = productSpecs(product);
                      return specs.valid ? specs.description : 'Specs missing';
                    })()}
                    {dbMoneyToPaisa(product.one_time_charges) > 0 &&
                      ` ${product.one_time_charges_label || 'One-time charges'} ${formatPkr(dbMoneyToPaisa(product.one_time_charges))}`}
                  </td>
                  <td className="py-1 pr-3">{product.is_active ? 'Active' : 'Inactive'}</td>
                  <td className="py-1 text-right">
                    {canManage && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onSave(
                          { table: 'products', row: { product_id: product.product_id, is_active: !product.is_active } },
                          product.is_active ? 'Product deactivated.' : 'Product activated.',
                        )}
                      >
                        {product.is_active ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {products.length === 0 && (
                <tr><td colSpan={6} className="py-2 text-muted-foreground">No products yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {canManage && (
          <form onSubmit={add} className="grid gap-3 md:grid-cols-4 md:items-end">
            <Field label="Model" id="product-name">
              <Input id="product-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Redmi 15C" required />
            </Field>
            <Field label="Brand" id="product-brand">
              <Input id="product-brand" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Xiaomi" />
            </Field>
            <Field label="Category" id="product-category">
              <select id="product-category" className={selectClass} value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}>
                {PRODUCT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Cash price (Rs)" id="product-price">
              <Input id="product-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)}
                placeholder="32000" aria-invalid={price !== '' && !cashPrice} required />
            </Field>
            {category === 'mobile' && (
              <Field label="PTA status" id="product-pta">
                <select id="product-pta" className={selectClass} value={pta} onChange={(e) => setPta(e.target.value as PtaStatus)}>
                  <option value="approved">{PTA_LABELS.approved}</option>
                  <option value="non_pta">{PTA_LABELS.non_pta}</option>
                </select>
              </Field>
            )}
            {category === 'appliance' && (
              <>
                <Field label="Appliance type" id="product-appliance-type">
                  <select id="product-appliance-type" className={selectClass} value={appliance.type}
                    onChange={(e) => setAppliance({ ...appliance, type: e.target.value })}>
                    <option value="">Not specified</option>
                    {APPLIANCE_TYPES.map((t) => <option key={t} value={t}>{APPLIANCE_TYPE_LABELS[t]}</option>)}
                  </select>
                </Field>
                <Field label="Capacity / size" id="product-appliance-capacity">
                  <Input id="product-appliance-capacity" value={appliance.capacity} placeholder="12 cu ft, 8 kg, 1.5 ton"
                    onChange={(e) => setAppliance({ ...appliance, capacity: e.target.value })} />
                </Field>
                <Field label="Warranty" id="product-appliance-warranty">
                  <Input id="product-appliance-warranty" value={appliance.warranty} placeholder="10-year compressor"
                    onChange={(e) => setAppliance({ ...appliance, warranty: e.target.value })} />
                </Field>
                <Field label="Included / not included" id="product-appliance-notes">
                  <Input id="product-appliance-notes" value={appliance.notes} placeholder="Stand sold separately"
                    onChange={(e) => setAppliance({ ...appliance, notes: e.target.value })} />
                </Field>
                <div className="flex items-center gap-4 text-sm md:col-span-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={appliance.inverter}
                      onChange={(e) => setAppliance({ ...appliance, inverter: e.target.checked })} />
                    Inverter model
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={appliance.acDc}
                      onChange={(e) => setAppliance({ ...appliance, acDc: e.target.checked })} />
                    Runs on AC/DC (solar)
                  </label>
                </div>
              </>
            )}
            {category === 'solar' && (
              <>
                <Field label="Solar use" id="product-solar-application">
                  <select id="product-solar-application" className={selectClass} value={solar.application}
                    onChange={(e) => setSolar({ ...solar, application: e.target.value })}>
                    <option value="home">Home / business (rooftop)</option>
                    <option value="tubewell">Tubewell (water pump)</option>
                  </select>
                </Field>
                {isPump && (
                  <>
                    <Field label="Pump power (HP)" id="product-pump-hp">
                      <Input id="product-pump-hp" inputMode="decimal" value={solar.hp} placeholder="10"
                        onChange={(e) => setSolar({ ...solar, hp: e.target.value })} />
                    </Field>
                    <Field label="Motor type" id="product-pump-motor">
                      <select id="product-pump-motor" className={selectClass} value={solar.motorType}
                        onChange={(e) => setSolar({ ...solar, motorType: e.target.value })}>
                        {PUMP_MOTOR_TYPES.map((t) => <option key={t} value={t}>{PUMP_MOTOR_LABELS[t]}</option>)}
                      </select>
                    </Field>
                    <Field label="Motor supply" id="product-pump-supply">
                      <select id="product-pump-supply" className={selectClass} value={solar.supply}
                        onChange={(e) => setSolar({ ...solar, supply: e.target.value })}>
                        <option value="ac">AC motor (needs a VFD)</option>
                        <option value="dc">DC / BLDC pump (own controller)</option>
                      </select>
                    </Field>
                    <Field label="Pump brand" id="product-pump-brand">
                      <Input id="product-pump-brand" value={solar.pumpBrand}
                        onChange={(e) => setSolar({ ...solar, pumpBrand: e.target.value })} />
                    </Field>
                    {solar.supply === 'ac' && (
                      <Field label="VFD brand" id="product-vfd-brand">
                        <Input id="product-vfd-brand" value={solar.vfdBrand}
                          onChange={(e) => setSolar({ ...solar, vfdBrand: e.target.value })} />
                      </Field>
                    )}
                    <Field label="Pump cable included (m)" id="product-pump-cable">
                      <Input id="product-pump-cable" inputMode="numeric" value={solar.cable} placeholder="100"
                        onChange={(e) => setSolar({ ...solar, cable: e.target.value })} />
                    </Field>
                    <Field label="Rated head (ft)" id="product-pump-head">
                      <Input id="product-pump-head" inputMode="numeric" value={solar.head} placeholder="250"
                        onChange={(e) => setSolar({ ...solar, head: e.target.value })} />
                    </Field>
                    {solar.supply === 'ac' && (
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={solar.vfd}
                          onChange={(e) => setSolar({ ...solar, vfd: e.target.checked })} />
                        VFD (solar pump inverter) included
                      </label>
                    )}
                  </>
                )}
                <Field label="Panel size (kW)" id="product-solar-size">
                  <Input id="product-solar-size" inputMode="decimal" value={solar.size}
                    onChange={(e) => setSolar({ ...solar, size: e.target.value })} placeholder="5"
                    aria-invalid={solar.size !== '' && !solarSpecs} />
                </Field>
                {!isPump && <>
                <Field label="System type" id="product-solar-type">
                  <select id="product-solar-type" className={selectClass} value={solar.type}
                    onChange={(e) => setSolar({ ...solar, type: e.target.value })}>
                    {SOLAR_SYSTEM_TYPES.map((t) => <option key={t} value={t}>{SOLAR_TYPE_LABELS[t]}</option>)}
                  </select>
                </Field>
                <Field label="Roof area needed (sq ft)" id="product-solar-roof">
                  <Input id="product-solar-roof" inputMode="numeric" value={solar.roof}
                    onChange={(e) => setSolar({ ...solar, roof: e.target.value })} placeholder="350" />
                </Field>
                <Field label="Suits (typical load)" id="product-solar-load">
                  <Input id="product-solar-load" value={solar.load}
                    onChange={(e) => setSolar({ ...solar, load: e.target.value })} placeholder="2 ACs, fridge, fans" />
                </Field>
                <div className="flex items-center gap-4 text-sm md:col-span-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={solar.netMetering}
                      onChange={(e) => setSolar({ ...solar, netMetering: e.target.checked })} />
                    Net metering included
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={solar.battery}
                      onChange={(e) => setSolar({ ...solar, battery: e.target.checked })} />
                    Battery included
                  </label>
                </div>
                </>}
              </>
            )}
            <Field label="One-time charges at signing (Rs)" id="product-charges">
              <Input id="product-charges" inputMode="decimal" value={charges} onChange={(e) => setCharges(e.target.value)}
                aria-invalid={oneTimeCharges === null} />
            </Field>
            <Field label="Charges description" id="product-charges-label">
              <Input id="product-charges-label" value={chargesLabel} onChange={(e) => setChargesLabel(e.target.value)}
                placeholder="Registration and number plate" maxLength={100} />
            </Field>
            <Button type="submit" disabled={!valid}>Add product</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Price lists
// ---------------------------------------------------------------------------

function PriceListCard({ products, prices, canManage, onSave }: {
  products: ReturnType<typeof useProducts>['data'] & object;
  prices: ReturnType<typeof usePriceList>['data'] & object;
  canManage: boolean;
  onSave: SaveFn;
}) {
  const [productId, setProductId] = useState('');
  const [months, setMonths] = useState('6');
  const [price, setPrice] = useState('');
  const product = products.find((p) => p.product_id === productId);
  const rows = prices.filter((row) => row.product_id === productId).sort((a, b) => a.months - b.months);
  const installmentPrice = parsePkr(price);
  const cash = product ? dbMoneyToPaisa(product.cash_price) : 0;
  const valid = !!product && !!installmentPrice && installmentPrice >= cash;

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || !installmentPrice) return;
    const ok = await onSave({
      table: 'product_installment_prices',
      row: { product_id: productId, months: Number(months), installment_price: rupees(installmentPrice) },
    }, 'Price saved.');
    if (ok) setPrice('');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Installment price lists</CardTitle>
        <CardDescription>
          Total price on installments per tenure (advance included), used by &quot;price list&quot; plans.
          Example: cash 32,000 → 45,000 over 6 months.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Field label="Product" id="price-product">
          <select id="price-product" className={selectClass} value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">Select a product</option>
            {products.map((p) => <option key={p.product_id} value={p.product_id}>{p.name}</option>)}
          </select>
        </Field>

        {product && (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3">Tenure</th><th className="py-1 pr-3">Installment price</th>
              <th className="py-1 pr-3">Markup over cash</th><th />
            </tr></thead>
            <tbody>
              {rows.map((row) => {
                const listed = dbMoneyToPaisa(row.installment_price);
                return (
                  <tr key={row.months}>
                    <td className="py-1 pr-3">{row.months} months</td>
                    <td className="py-1 pr-3">{formatPkr(listed)}</td>
                    <td className="py-1 pr-3">{formatPkr(listed - cash)}</td>
                    <td className="py-1 text-right">
                      {canManage && (
                        <Button variant="ghost" size="sm" onClick={() => onSave(
                          { table: 'product_installment_prices', row, remove: true }, 'Price removed.')}>
                          Remove
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={4} className="py-2 text-muted-foreground">No prices listed for this product.</td></tr>
              )}
            </tbody>
          </table>
        )}

        {canManage && product && (
          <form onSubmit={add} className="grid gap-3 md:grid-cols-3 md:items-end">
            <Field label="Tenure" id="price-months">
              <select id="price-months" className={selectClass} value={months} onChange={(e) => setMonths(e.target.value)}>
                {COMMON_TENURES.map((m) => <option key={m} value={m}>{m} months</option>)}
              </select>
            </Field>
            <Field label="Installment price (Rs)" id="price-value">
              <Input id="price-value" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)}
                placeholder="45000" aria-invalid={price !== '' && !valid} />
            </Field>
            <Button type="submit" disabled={!valid}>Save price</Button>
          </form>
        )}
        {product && price !== '' && installmentPrice !== null && installmentPrice < cash && (
          <p className="text-sm text-destructive">The installment price cannot be below the cash price.</p>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

interface PlanDraft {
  name: string;
  category: '' | ProductCategory;
  method: FinancingMethod;
  rate: string;
  fixedCharge: string;
  tenures: number[];
  minAdvancePercent: string;
  minAdvanceAmount: string;
  feeAmount: string;
  feePercent: string;
  maxChargePercent: string;
  rounding: number;
  guarantors: number;
  documents: string;
  cheques: string;
  /** Rs; blank = no high-value rule. */
  highValueAmount: string;
  highValueCheques: string;
  ptaOnly: boolean;
  islamic: boolean;
  financier: Financier;
  /** Harvest: one payment every 6 months; tenures are then numbers of payments. */
  harvest: boolean;
}

const EMPTY_PLAN: PlanDraft = {
  name: '', category: '', method: 'installment_price', rate: '', fixedCharge: '', tenures: [3, 6, 9, 12],
  minAdvancePercent: '25', minAdvanceAmount: '0', feeAmount: '0', feePercent: '0', maxChargePercent: '50',
  rounding: 100, guarantors: 1, documents: 'Customer CNIC copy, Guarantor CNIC copy',
  cheques: '0', highValueAmount: '', highValueCheques: '0', ptaOnly: false, islamic: false, financier: 'shop',
  harvest: false,
};

/** Validate a plan draft into a database row; returns an error message instead when invalid. */
export function planDraftToRow(draft: PlanDraft): Partial<FinancingPlan> | string {
  if (draft.name.trim().length < 2) return 'Enter a plan name.';
  if (draft.tenures.length === 0) return 'Choose at least one tenure.';
  const isRate = RATE_METHODS.includes(draft.method);
  const rate = isRate ? parsePercent(draft.rate) : null;
  if (isRate && !rate) return 'Enter the markup rate (%).';
  const fixed = draft.method === 'fixed_markup' ? parsePkr(draft.fixedCharge) : null;
  if (draft.method === 'fixed_markup' && !fixed) return 'Enter the fixed markup amount.';
  const minAdvanceBp = parsePercent(draft.minAdvancePercent);
  const minAdvance = parsePkr(draft.minAdvanceAmount);
  const fee = parsePkr(draft.feeAmount);
  const feeBp = parsePercent(draft.feePercent);
  const maxCharge = parsePercent(draft.maxChargePercent);
  if (minAdvanceBp === null || minAdvanceBp > 10_000) return 'Minimum advance % must be between 0 and 100.';
  if (minAdvance === null || fee === null) return 'Enter valid amounts.';
  if (feeBp === null || feeBp > 2_000) return 'Fee % must be between 0 and 20.';
  if (maxCharge === null || maxCharge > 20_000) return 'Markup cap must be between 0 and 200%.';
  if (!/^\d{1,2}$/.test(draft.cheques) || Number(draft.cheques) > 60) return 'Post-dated cheques must be 0–60.';
  const highValue = draft.highValueAmount.trim() ? parsePkr(draft.highValueAmount) : null;
  if (draft.highValueAmount.trim() && !highValue) return 'High-value amount must be a positive amount.';
  if (!/^\d{1,2}$/.test(draft.highValueCheques) || Number(draft.highValueCheques) > 60) return 'High-value cheques must be 0–60.';
  if (highValue && Number(draft.highValueCheques) === 0) return 'Enter how many cheques high-value items need.';
  if (draft.harvest && !HARVEST_METHODS.includes(draft.method)) {
    return 'Harvest plans use no markup, a fixed markup, a percentage, or a flat monthly rate; reducing-balance and price-list pricing are monthly only.';
  }
  if (draft.islamic && draft.method === 'reducing_balance_monthly') {
    return 'Islamic plans need a fixed sale price; reducing-balance pricing is not allowed.';
  }
  return {
    name: draft.name.trim(),
    category: draft.category || null,
    pricing_method: draft.method,
    rate_basis_points: rate,
    fixed_charge: fixed === null ? null : rupees(fixed),
    allowed_months: [...draft.tenures].sort((a, b) => a - b),
    payment_interval_months: draft.harvest ? HARVEST_INTERVAL_MONTHS : 1,
    min_advance_basis_points: minAdvanceBp,
    min_advance_amount: rupees(minAdvance),
    upfront_fee_amount: rupees(fee),
    upfront_fee_basis_points: feeBp,
    max_charge_basis_points: maxCharge,
    rounding_unit_paisa: draft.rounding,
    guarantors_required: draft.guarantors,
    documents_required: draft.documents.split(',').map((d) => d.trim()).filter(Boolean),
    post_dated_cheques_required: Number(draft.cheques),
    high_value_amount: highValue ? rupees(highValue) : null,
    high_value_cheques: highValue ? Number(draft.highValueCheques) : 0,
    requires_pta_approved: draft.ptaOnly,
    islamic_mode: draft.islamic,
    financed_by: draft.financier,
    is_active: true,
  };
}

function PlansCard({ plans, canManage, onSave }: {
  plans: FinancingPlan[];
  canManage: boolean;
  onSave: SaveFn;
}) {
  const [draft, setDraft] = useState<PlanDraft>(EMPTY_PLAN);
  const [error, setError] = useState<string | null>(null);
  const update = <K extends keyof PlanDraft>(key: K, value: PlanDraft[K]) => setDraft({ ...draft, [key]: value });

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const row = planDraftToRow(draft);
    if (typeof row === 'string') { setError(row); return; }
    setError(null);
    if (await onSave({ table: 'financing_plans', row }, 'Plan added.')) setDraft(EMPTY_PLAN);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Financing plans</CardTitle>
        <CardDescription>
          How you price installments. Changing a plan&apos;s pricing creates a new version; existing
          applications keep the terms they were quoted.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th className="py-1 pr-3">Plan</th><th className="py-1 pr-3">Pricing</th>
              <th className="py-1 pr-3">Tenures</th><th className="py-1 pr-3">Min advance</th>
              <th className="py-1 pr-3">Markup cap</th><th className="py-1 pr-3">Guarantors</th><th />
            </tr></thead>
            <tbody>
              {plans.map((plan) => (
                <tr key={plan.plan_id} className={plan.is_active ? '' : 'text-muted-foreground'}>
                  <td className="py-1 pr-3">{plan.name}<br /><span className="text-xs">{plan.category ?? 'all categories'} · v{plan.version}</span></td>
                  <td className="py-1 pr-3">{describePlan(plan)}</td>
                  <td className="py-1 pr-3">{plan.allowed_months.join(', ')} {isHarvestPlan(plan) ? 'harvest payments' : 'mo'}</td>
                  <td className="py-1 pr-3">{formatPercent(plan.min_advance_basis_points)}</td>
                  <td className="py-1 pr-3">{formatPercent(plan.max_charge_basis_points)}</td>
                  <td className="py-1 pr-3">{plan.guarantors_required}</td>
                  <td className="py-1 text-right">
                    {canManage && (
                      <Button variant="ghost" size="sm" onClick={() => onSave(
                        { table: 'financing_plans', row: { plan_id: plan.plan_id, is_active: !plan.is_active } },
                        plan.is_active ? 'Plan deactivated.' : 'Plan activated.')}>
                        {plan.is_active ? 'Deactivate' : 'Activate'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {plans.length === 0 && (
                <tr><td colSpan={7} className="py-2 text-muted-foreground">No plans yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {canManage && (
          <form onSubmit={add} className="space-y-4 rounded-md border p-4">
            <h3 className="font-medium">New plan</h3>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label="Plan name" id="plan-name">
                <Input id="plan-name" value={draft.name} onChange={(e) => update('name', e.target.value)}
                  placeholder="Bike installments" />
              </Field>
              <Field label="Category" id="plan-category">
                <select id="plan-category" className={selectClass} value={draft.category}
                  onChange={(e) => update('category', e.target.value as PlanDraft['category'])}>
                  <option value="">All categories</option>
                  {PRODUCT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Pricing method" id="plan-method">
                <select id="plan-method" className={selectClass} value={draft.method}
                  onChange={(e) => update('method', e.target.value as FinancingMethod)}>
                  {FINANCING_METHODS.map((m) => <option key={m} value={m}>{PRICING_METHOD_LABELS[m]}</option>)}
                </select>
              </Field>
              {RATE_METHODS.includes(draft.method) && (
                <Field label={draft.method === 'flat_monthly_percent'
                  ? draft.harvest ? 'Rate per month of the term (%)' : 'Rate per month (%)'
                  : 'Markup rate (%)'} id="plan-rate">
                  <Input id="plan-rate" inputMode="decimal" value={draft.rate} onChange={(e) => update('rate', e.target.value)} placeholder="1.5" />
                </Field>
              )}
              {draft.method === 'fixed_markup' && (
                <Field label="Fixed markup (Rs)" id="plan-fixed">
                  <Input id="plan-fixed" inputMode="decimal" value={draft.fixedCharge} onChange={(e) => update('fixedCharge', e.target.value)} />
                </Field>
              )}
              <Field label="Payments" id="plan-payments">
                <select id="plan-payments" className={selectClass} value={draft.harvest ? 'harvest' : 'monthly'}
                  onChange={(e) => {
                    const harvest = e.target.value === 'harvest';
                    setDraft({ ...draft, harvest, tenures: harvest ? [2, 4] : [3, 6, 9, 12] });
                  }}>
                  <option value="monthly">Every month</option>
                  <option value="harvest">Every 6 months (after Rabi/Kharif harvest)</option>
                </select>
              </Field>
              <Field label="Minimum advance (% of cash)" id="plan-min-adv-pct">
                <Input id="plan-min-adv-pct" inputMode="decimal" value={draft.minAdvancePercent}
                  onChange={(e) => update('minAdvancePercent', e.target.value)} />
              </Field>
              <Field label="Minimum advance (Rs)" id="plan-min-adv">
                <Input id="plan-min-adv" inputMode="decimal" value={draft.minAdvanceAmount}
                  onChange={(e) => update('minAdvanceAmount', e.target.value)} />
              </Field>
              <Field label="File/processing fee (Rs)" id="plan-fee">
                <Input id="plan-fee" inputMode="decimal" value={draft.feeAmount} onChange={(e) => update('feeAmount', e.target.value)} />
              </Field>
              <Field label="File/processing fee (% of cash)" id="plan-fee-pct">
                <Input id="plan-fee-pct" inputMode="decimal" value={draft.feePercent} onChange={(e) => update('feePercent', e.target.value)} />
              </Field>
              <Field label="Markup cap (% of balance)" id="plan-cap">
                <Input id="plan-cap" inputMode="decimal" value={draft.maxChargePercent}
                  onChange={(e) => update('maxChargePercent', e.target.value)} />
              </Field>
              <Field label="Round installments to" id="plan-rounding">
                <select id="plan-rounding" className={selectClass} value={draft.rounding}
                  onChange={(e) => update('rounding', Number(e.target.value))}>
                  {ROUNDING_UNITS.map((u) => <option key={u} value={u}>{roundingLabel(u)}</option>)}
                </select>
              </Field>
              <Field label="Guarantors required" id="plan-guarantors">
                <select id="plan-guarantors" className={selectClass} value={draft.guarantors}
                  onChange={(e) => update('guarantors', Number(e.target.value))}>
                  {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field label="Documents (comma separated)" id="plan-docs">
                <Input id="plan-docs" value={draft.documents} onChange={(e) => update('documents', e.target.value)} />
              </Field>
              <Field label="Financed by" id="plan-financier">
                <select id="plan-financier" className={selectClass} value={draft.financier}
                  onChange={(e) => update('financier', e.target.value as Financier)}>
                  <option value="shop">This shop (installment contract)</option>
                  <option value="partner_bank">Partner bank (quote and referral only)</option>
                </select>
              </Field>
              <Field label="Post-dated cheques required" id="plan-cheques">
                <Input id="plan-cheques" inputMode="numeric" value={draft.cheques} onChange={(e) => update('cheques', e.target.value)} />
              </Field>
              <Field label="High-value items: cash price above (Rs)" id="plan-high-value">
                <Input id="plan-high-value" inputMode="numeric" placeholder="100000 (blank = no rule)" value={draft.highValueAmount}
                  onChange={(e) => update('highValueAmount', e.target.value)} />
              </Field>
              <Field label="…then post-dated cheques required" id="plan-high-value-cheques">
                <Input id="plan-high-value-cheques" inputMode="numeric" value={draft.highValueCheques}
                  onChange={(e) => update('highValueCheques', e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-6 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draft.ptaOnly} onChange={(e) => update('ptaOnly', e.target.checked)} />
                PTA-approved phones only
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draft.islamic} onChange={(e) => update('islamic', e.target.checked)} />
                Islamic plan (fixed sale price, no reducing-balance pricing)
              </label>
            </div>
            <fieldset>
              <legend className="text-sm font-medium">
                {draft.harvest ? 'Harvest payments offered (one every 6 months)' : 'Tenures offered (months)'}
              </legend>
              {draft.harvest && draft.method === 'flat_monthly_percent' && (
                <p className="text-xs text-muted-foreground">
                  Markup is charged for every month of the term: 4 payments = 24 months.
                </p>
              )}
              <div className="mt-1 flex flex-wrap gap-3">
                {(draft.harvest ? HARVEST_PAYMENTS : COMMON_TENURES).map((m) => (
                  <label key={m} className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.tenures.includes(m)}
                      onChange={(e) => update('tenures', e.target.checked
                        ? [...draft.tenures, m]
                        : draft.tenures.filter((t) => t !== m))}
                    />
                    {m}
                  </label>
                ))}
              </div>
            </fieldset>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit">Add plan</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

function download(filename: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** First due date for exported quotes: one month from today (local date). */
function nextMonthDate(): string {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function ImportExportCard({ products, plans, prices, canManage }: {
  products: ReturnType<typeof useProducts>['data'] & object;
  plans: FinancingPlan[];
  prices: ReturnType<typeof usePriceList>['data'] & object;
  canManage: boolean;
}) {
  const importCatalog = useImportCatalog();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const readFile = async (file: File | undefined) => {
    setStatus(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setResult(null); setStatus('The file must be 2 MB or smaller.'); return; }
    setResult(parseCatalogCsv(await file.text()));
  };

  const runImport = async () => {
    if (!result?.products.length) return;
    try {
      const { imported, skipped } = await importCatalog.mutateAsync(result.products);
      setStatus(`Imported ${imported} product(s).${skipped.length ? ` Skipped existing: ${skipped.join(', ')}.` : ''}`);
      setResult(null);
    } catch (error) {
      console.error('Catalogue import failed', error);
      setStatus('Import stopped with an error. Some products may already be saved; check the list above before importing again (existing names are skipped).');
    }
  };

  const exportForAssistant = () => {
    const records = buildAgentCatalog(products, plans, prices, nextMonthDate());
    download('catalogue-for-assistant.json', 'application/json', JSON.stringify(records, null, 2));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import and export</CardTitle>
        <CardDescription>
          Import products and price lists from a CSV you are allowed to use (your own price sheet or a
          licensed dataset). Export every product&apos;s terms as JSON for a chat or voice assistant.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => download('catalogue-template.csv', 'text/csv', CATALOG_CSV_TEMPLATE)}>
            Download CSV template
          </Button>
          <Button type="button" variant="outline" onClick={exportForAssistant} disabled={products.length === 0}>
            Export for assistant (JSON)
          </Button>
        </div>

        {canManage && (
          <div className="space-y-2">
            <Label htmlFor="catalogue-csv">Import CSV</Label>
            <Input id="catalogue-csv" type="file" accept=".csv,text/csv" onChange={(e) => readFile(e.target.files?.[0])} />
            {result && (
              <div className="space-y-2 text-sm">
                <p>{result.products.length} valid row(s), {result.errors.length} with problems.</p>
                {result.errors.length > 0 && (
                  <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-destructive">
                    {result.errors.map((error) => <li key={`${error.line}-${error.message}`}>Line {error.line}: {error.message}</li>)}
                  </ul>
                )}
                <Button type="button" onClick={runImport} disabled={!result.products.length || importCatalog.isPending}>
                  {importCatalog.isPending ? 'Importing…' : `Import ${result.products.length} product(s)`}
                </Button>
              </div>
            )}
          </div>
        )}
        {status && <p role="status" className="text-sm">{status}</p>}
      </CardContent>
    </Card>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
