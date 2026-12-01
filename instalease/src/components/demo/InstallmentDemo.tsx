'use client';

/**
 * Customer-facing product demo: pick a category, product, plan, advance and
 * tenure, and see the real `installments-v2` quote animate in, with the
 * schedule, the paperwork the shop will ask for, and product edge cases.
 * Runs entirely in the browser on the illustrative demo catalogue; nothing is
 * saved and no account is needed.
 */

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  Bike,
  CheckCircle2,
  ClipboardCheck,
  Droplets,
  FileSignature,
  Info,
  Languages,
  Refrigerator,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Paisa, Quote } from '@/lib/domain/installments';
import {
  canCreateApplication,
  describePlan,
  isHarvestPlan,
  minimumAdvanceFor,
  planOptions,
  planProductIssues,
  plansForCategory,
  postDatedChequesRequired,
  priceListLookup,
  productDealFields,
  type FinancingPlan,
  type Product,
} from '@/lib/domain/financing-plans';
import { DEMO_PLANS, DEMO_PRICE_LIST, DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';
import { productSpecs } from '@/lib/domain/product-specs';
import { isTubewell, parseSolarAttributes, solarSiteNotes } from '@/lib/domain/solar';
import { quoteErrorMessages } from '@/lib/domain/quote-messages';
import { cn } from '@/lib/utils';
import { DEMO_COPY, type DemoCopy, type DemoLang } from './demo-copy';

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

type CategoryKey = 'mobile' | 'motorcycle' | 'appliance' | 'solar' | 'tubewell';

const CATEGORIES: { key: CategoryKey; icon: LucideIcon }[] = [
  { key: 'mobile', icon: Smartphone },
  { key: 'motorcycle', icon: Bike },
  { key: 'appliance', icon: Refrigerator },
  { key: 'solar', icon: Sun },
  { key: 'tubewell', icon: Droplets },
];

const CopyContext = createContext<DemoCopy>(DEMO_COPY.en);
const useCopy = () => useContext(CopyContext);

const PRODUCTS = Object.values(DEMO_PRODUCTS) as Product[];
const PLANS = Object.values(DEMO_PLANS) as FinancingPlan[];
const FIRST_DUE = '2027-01-10';

function categoryOf(product: Product): CategoryKey | null {
  if (product.category === 'solar') {
    const specs = parseSolarAttributes(product.attributes);
    return specs && isTubewell(specs) ? 'tubewell' : 'solar';
  }
  return product.category === 'mobile' || product.category === 'motorcycle' || product.category === 'appliance'
    ? product.category : null;
}

const priceFor = (product: Product) => (months: number) => priceListLookup(DEMO_PRICE_LIST, product.product_id, months);

const TUBEWELL_PLAN_IDS = new Set([DEMO_PLANS.solarTubewell.plan_id, DEMO_PLANS.tubewellHarvest.plan_id]);

/** Plans that can quote this product at their minimum advance (demo: tubewell plan only for pumps). */
function plansFor(product: Product): FinancingPlan[] {
  const pump = categoryOf(product) === 'tubewell';
  return plansForCategory(PLANS, product.category).filter((plan) => {
    if (planProductIssues(plan, product).length) return false;
    if (TUBEWELL_PLAN_IDS.has(plan.plan_id) !== pump && product.category === 'solar') return false;
    const fields = productDealFields(product);
    const advance = minimumAdvanceFor(plan, fields.cashPrice);
    return planOptions(plan, { ...fields, advance: { mode: 'amount', amount: advance }, firstDueDate: FIRST_DUE },
      priceFor(product)).some((option) => option.result.ok);
  });
}

// ---------------------------------------------------------------------------
// Motion helpers
// ---------------------------------------------------------------------------

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
function usePrefersReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

/** Animates a number towards `target` (ease-out, ~450 ms); jumps straight there with reduced motion. */
function useCountUp(target: number, reduced: boolean) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reduced) { from.current = target; return; }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 450);
      const eased = 1 - (1 - t) ** 3;
      const next = Math.round(origin + (target - origin) * eased);
      setValue(next);
      from.current = next;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, reduced]);
  return reduced ? target : value;
}

/** "Rs 13,730" — rupees only, paisa shown when present. */
function rs(paisa: Paisa) {
  const rupees = Math.floor(Math.abs(paisa) / 100).toLocaleString('en-PK');
  const rest = Math.abs(paisa) % 100;
  return `${paisa < 0 ? '-' : ''}Rs ${rupees}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

function Money({ paisa, reduced, className }: { paisa: Paisa; reduced: boolean; className?: string }) {
  return <span className={cn('tabular-nums', className)}>{rs(useCountUp(paisa, reduced))}</span>;
}

const enter = 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500 motion-safe:fill-mode-both';

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function InstallmentDemo({ initialLang = 'en' }: { initialLang?: DemoLang }) {
  const reduced = usePrefersReducedMotion();
  const [lang, setLang] = useState<DemoLang>(initialLang);
  const t = DEMO_COPY[lang];
  /** Keeps `?lang=ur` in the address bar so shops can share the Urdu link. */
  const toggleLang = () => {
    const next: DemoLang = lang === 'en' ? 'ur' : 'en';
    setLang(next);
    const url = new URL(window.location.href);
    if (next === 'ur') url.searchParams.set('lang', 'ur'); else url.searchParams.delete('lang');
    window.history.replaceState(window.history.state, '', url);
  };
  const [category, setCategory] = useState<CategoryKey>('mobile');
  const productsInCategory = useMemo(() => PRODUCTS.filter((p) => categoryOf(p) === category && plansFor(p).length), [category]);
  const [productId, setProductId] = useState(productsInCategory[0]?.product_id ?? '');
  const product = productsInCategory.find((p) => p.product_id === productId) ?? productsInCategory[0];
  const plans = useMemo(() => (product ? plansFor(product) : []), [product]);
  const [planId, setPlanId] = useState('');
  const plan = plans.find((p) => p.plan_id === planId) ?? plans[0];

  const fields = product ? productDealFields(product) : null;
  const minPercent = plan && fields
    ? Math.min(80, Math.ceil((minimumAdvanceFor(plan, fields.cashPrice) / fields.cashPrice) * 100 / 5) * 5)
    : 0;
  const [advancePercent, setAdvancePercent] = useState(30);
  const percent = Math.max(advancePercent, minPercent);

  const options = useMemo(() => (plan && fields && product ? planOptions(plan, {
    ...fields, advance: { mode: 'percent', basisPoints: percent * 100 }, firstDueDate: FIRST_DUE,
  }, priceFor(product)) : []), [plan, fields?.cashPrice, fields?.oneTimeCharges, percent, product]); // eslint-disable-line react-hooks/exhaustive-deps
  const okOptions = options.flatMap((o) => (o.result.ok ? [{ months: o.installmentCount, quote: o.result.quote }] : []));
  const [months, setMonths] = useState<number | null>(null);
  const selected = okOptions.find((o) => o.months === months) ?? okOptions[Math.min(1, okOptions.length - 1)];
  const quote = selected?.quote;
  const failed = options.find((o) => o.installmentCount === months && !o.result.ok);

  const chooseCategory = (key: CategoryKey) => {
    setCategory(key);
    const first = PRODUCTS.find((p) => categoryOf(p) === key && plansFor(p).length);
    setProductId(first?.product_id ?? '');
    setPlanId('');
    setMonths(null);
  };

  return (
    <CopyContext.Provider value={t}>
    <div lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'} className={cn('min-h-screen bg-background text-foreground', lang === 'ur' && 'leading-relaxed')}>
      <div className="mx-auto flex max-w-6xl justify-end px-4 pt-4">
        <button
          type="button"
          onClick={toggleLang}
          lang={lang === 'en' ? 'ur' : 'en'}
          aria-label={t.switchLabel}
          className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-sm transition-colors hover:border-purple-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
        >
          <Languages className="size-4 text-purple-600" aria-hidden /> {t.switchTo}
        </button>
      </div>
      <Hero reduced={reduced} />

      <main className="mx-auto max-w-6xl space-y-10 px-4 pb-20">
        {/* Step 1: category */}
        <section aria-labelledby="step-category" className="space-y-4">
          <StepTitle id="step-category" step={1} title={t.step1} />
          <div role="tablist" aria-label={t.categoryAria} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {CATEGORIES.map(({ key, icon: Icon }, index) => { const [label, tagline] = t.categories[key]; return (
              <button
                key={key}
                role="tab"
                aria-selected={category === key}
                onClick={() => chooseCategory(key)}
                style={{ animationDelay: `${index * 60}ms` }}
                className={cn(
                  enter,
                  'group rounded-xl border p-4 text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500',
                  category === key
                    ? 'border-transparent bg-gradient-to-br from-purple-600 to-blue-500 text-white shadow-lg'
                    : 'bg-card hover:border-purple-300',
                )}
              >
                <Icon className={cn('mb-2 size-6 transition-transform duration-300 group-hover:scale-110',
                  category === key ? 'text-white' : 'text-purple-600')} aria-hidden />
                <div className="font-semibold">{label}</div>
                <div className={cn('text-xs', category === key ? 'text-white/80' : 'text-muted-foreground')}>{tagline}</div>
              </button>
            ); })}
          </div>
        </section>

        {/* Step 2: product */}
        <section aria-labelledby="step-product" className="space-y-4">
          <StepTitle id="step-product" step={2} title={t.step2} />
          <div key={category} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {productsInCategory.map((p, index) => {
              const specs = productSpecs(p);
              const active = p.product_id === product?.product_id;
              return (
                <button
                  key={p.product_id}
                  onClick={() => { setProductId(p.product_id); setPlanId(''); setMonths(null); }}
                  aria-pressed={active}
                  style={{ animationDelay: `${index * 70}ms` }}
                  className={cn(
                    enter,
                    'rounded-xl border bg-card p-4 text-left transition-all duration-300 hover:shadow-md',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500',
                    active ? 'border-purple-500 ring-2 ring-purple-500/30' : 'hover:border-purple-300',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium leading-snug"><bdi>{p.name.replace(' (illustrative)', '')}</bdi></div>
                    {active && <CheckCircle2 className="size-5 shrink-0 text-purple-600 motion-safe:animate-in motion-safe:zoom-in-50" aria-hidden />}
                  </div>
                  {p.brand && p.brand !== 'Generic' && <div className="text-xs text-muted-foreground">{p.brand}</div>}
                  <div className="mt-2 text-lg font-semibold">{rs(productDealFields(p).cashPrice)} <span className="text-xs font-normal text-muted-foreground">{t.cash}</span></div>
                  {specs.description && <div className="mt-1 text-xs text-muted-foreground">{specs.description}</div>}
                </button>
              );
            })}
          </div>
        </section>

        {product && plan && fields && (
          <section aria-labelledby="step-plan" className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
            {/* Step 3: plan, advance, tenure */}
            <div className="space-y-6">
              <StepTitle id="step-plan" step={3} title={t.step3} />
              <div className="flex flex-wrap gap-2">
                {plans.map((p) => (
                  <button
                    key={p.plan_id}
                    onClick={() => { setPlanId(p.plan_id); setMonths(null); }}
                    aria-pressed={p.plan_id === plan.plan_id}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-sm transition-colors duration-200',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500',
                      p.plan_id === plan.plan_id ? 'border-purple-600 bg-purple-600 text-white' : 'bg-card hover:border-purple-300',
                    )}
                  >
                    {p.name}
                    {!canCreateApplication(p) && <span className="ml-1 rounded bg-blue-100 px-1 text-[10px] text-blue-800">{t.bank}</span>}
                    {p.islamic_mode && <span className="ml-1 rounded bg-emerald-100 px-1 text-[10px] text-emerald-800">{t.islamic}</span>}
                  </button>
                ))}
              </div>
              <p dir="ltr" lang="en" className="text-sm text-muted-foreground">{describePlan(plan)}</p>
              {t.catalogueNote && <p className="text-xs text-muted-foreground">{t.catalogueNote}</p>}

              <div className="space-y-2 rounded-xl border bg-card p-4">
                <div className="flex items-baseline justify-between">
                  <label htmlFor="demo-advance" className="text-sm font-medium">{t.advance}</label>
                  <span className="text-sm tabular-nums">
                    <strong>{percent}%</strong> · <Money paisa={quote?.input.downPayment ?? 0} reduced={reduced} />
                  </span>
                </div>
                <input
                  id="demo-advance"
                  type="range"
                  min={minPercent}
                  max={80}
                  step={5}
                  value={percent}
                  onChange={(e) => setAdvancePercent(Number(e.target.value))}
                  className="w-full accent-purple-600"
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>{t.minimum(minPercent)}</span><span>80%</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium">{t.tenure}</div>
                <div className="flex flex-wrap gap-2">
                  {options.map((o) => (
                    <button
                      key={o.installmentCount}
                      disabled={!o.result.ok}
                      onClick={() => setMonths(o.installmentCount)}
                      aria-pressed={selected?.months === o.installmentCount}
                      className={cn(
                        'min-w-20 rounded-lg border px-3 py-2 text-sm transition-all duration-200',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 disabled:opacity-40',
                        selected?.months === o.installmentCount
                          ? 'border-transparent bg-gradient-to-br from-purple-600 to-blue-500 text-white shadow'
                          : 'bg-card hover:border-purple-300',
                      )}
                    >
                      <div className="font-semibold">{o.installmentCount} {isHarvestPlan(plan) ? t.harvests : t.monthsShort}</div>
                      {o.result.ok && <div className="text-xs opacity-80">{rs(o.result.quote.regularInstallment)}</div>}
                    </button>
                  ))}
                </div>
                {failed && !failed.result.ok && (
                  <p className="text-sm text-destructive">{quoteErrorMessages(failed.result).join(' ')}</p>
                )}
              </div>

              <Requirements product={product} plan={plan} cashPrice={fields.cashPrice} />
            </div>

            {/* Step 4: the quote */}
            {quote && <QuoteCard key={`${product.product_id}-${plan.plan_id}`} quote={quote} product={product} plan={plan} reduced={reduced} />}
          </section>
        )}

        <HowItWorks />

        <p className="text-center text-xs text-muted-foreground">{t.disclaimer}</p>
      </main>
    </div>
    </CopyContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function Hero({ reduced }: { reduced: boolean }) {
  const t = useCopy();
  const quotes = useCountUp(5, reduced);
  return (
    <header className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -top-32 left-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-purple-400/30 to-blue-400/30 blur-3xl motion-safe:animate-pulse" />
      <div className="relative mx-auto flex max-w-6xl flex-col items-center gap-5 px-4 pb-12 pt-16 text-center">
        <span className={cn(enter, 'inline-flex items-center gap-1.5 rounded-full border bg-card/80 px-3 py-1 text-xs backdrop-blur')}>
          <Sparkles className="size-3.5 text-purple-600" aria-hidden /> {t.badge}
        </span>
        <h1 className={cn(enter, 'max-w-3xl text-balance text-4xl font-bold tracking-tight sm:text-5xl')} style={{ animationDelay: '80ms' }}>
          {t.heroTitle}{' '}
          <span className="bg-gradient-to-r from-purple-600 to-blue-500 bg-clip-text text-transparent">{t.heroAccent}</span>
        </h1>
        <p className={cn(enter, 'max-w-2xl text-balance text-muted-foreground')} style={{ animationDelay: '160ms' }}>
          {t.heroText}
        </p>
        <div className={cn(enter, 'flex flex-wrap justify-center gap-6 pt-2 text-sm')} style={{ animationDelay: '240ms' }}>
          <Stat value={`${quotes}`} label={t.statFamilies} />
          <Stat value="3–60" label={t.statMonths} />
          <Stat value="Rs 0.01" label={t.statExact} />
        </div>
      </div>
    </header>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <div dir="ltr" className="text-2xl font-bold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function StepTitle({ id, step, title }: { id: string; step: number; title: string }) {
  return (
    <h2 id={id} className="flex items-center gap-3 text-lg font-semibold">
      <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-purple-600 to-blue-500 text-sm text-white">
        {step}
      </span>
      {title}
    </h2>
  );
}

function QuoteCard({ quote, product, plan, reduced }: { quote: Quote; product: Product; plan: FinancingPlan; reduced: boolean }) {
  const cash = quote.input.cashPrice;
  const total = quote.installmentPrice + quote.upfrontFee;
  const bar = (part: number) => `${Math.max(0, (part / total) * 100)}%`;
  const count = quote.schedule.length;
  const sameLast = quote.finalInstallment === quote.regularInstallment;
  const t = useCopy();
  const harvest = isHarvestPlan(plan);

  return (
    <div className="space-y-4">
      <StepTitle id="step-quote" step={4} title={t.step4} />
      <div className={cn(enter, 'overflow-hidden rounded-2xl border bg-card shadow-sm')}>
        <div className="bg-gradient-to-br from-purple-600 to-blue-500 p-6 text-white">
          <div className="text-sm text-white/80">{harvest ? t.harvestQist : t.monthlyQist}</div>
          <div className="text-4xl font-bold"><Money paisa={quote.regularInstallment} reduced={reduced} /></div>
          <div className="mt-1 text-sm text-white/80">
            {(harvest ? t.timesHarvest : t.times)(sameLast ? count : count - 1)}{!sameLast && <> {t.plusLast} <span className="tabular-nums">{rs(quote.finalInstallment)}</span></>}
          </div>
        </div>

        <div className="space-y-4 p-6">
          {/* Where the money goes */}
          <div>
            <div className="mb-1 flex h-3 overflow-hidden rounded-full bg-muted" role="img"
              aria-label={`Advance ${rs(quote.input.downPayment)}, remaining cash price ${rs(cash - quote.input.downPayment)}, markup ${rs(quote.charge)}`}>
              <div className="bg-emerald-500 transition-[width] duration-700 ease-out" style={{ width: bar(quote.input.downPayment + quote.upfrontFee) }} />
              <div className="bg-purple-500 transition-[width] duration-700 ease-out" style={{ width: bar(cash - quote.input.downPayment) }} />
              <div className="bg-amber-400 transition-[width] duration-700 ease-out" style={{ width: bar(quote.charge) }} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <Legend className="bg-emerald-500" label={t.paidAtSigning} />
              <Legend className="bg-purple-500" label={t.cashFinanced} />
              <Legend className="bg-amber-400" label={t.markup} />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Row label={t.cashPrice} value={<Money paisa={cash} reduced={reduced} />} />
            <Row label={t.dueAtSigning} value={<Money paisa={quote.dueAtSigning} reduced={reduced} />} />
            <Row label={t.markup} value={<><Money paisa={quote.charge} reduced={reduced} /> <span className="text-xs text-muted-foreground">({(quote.chargeBasisPointsOfCashPrice / 100).toFixed(1)}%)</span></>} />
            <Row label={t.totalOnInstallments} value={<Money paisa={quote.installmentPrice} reduced={reduced} className="font-semibold" />} />
          </dl>

          {/* Balance falling to zero */}
          <div>
            <div className="mb-2 text-xs font-medium text-muted-foreground">{t.balanceAfter}</div>
            <div className="flex h-24 items-end gap-0.5" aria-hidden>
              {quote.schedule.map((row, index) => (
                <div
                  key={`${count}-${row.number}`}
                  title={`${row.dueDate}: ${rs(row.amount)} · balance ${rs(row.balanceAfter)}`}
                  className="flex-1 origin-bottom rounded-t bg-gradient-to-t from-purple-600 to-blue-400 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-6 motion-safe:fill-mode-both"
                  style={{
                    height: `${Math.max(3, (row.balanceAfter / quote.financedTotal) * 100)}%`,
                    animationDelay: `${Math.min(index * 35, 900)}ms`,
                  }}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
              <span>{quote.schedule[0]?.dueDate}</span><span>{t.paidOff} <bdi>{quote.schedule[count - 1]?.dueDate}</bdi></span>
            </div>
          </div>

          {!canCreateApplication(plan) && (
            <p className="flex gap-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t.bankNote}
            </p>
          )}
          <ProductNotes product={product} plan={plan} />
        </div>
      </div>
      <Link
        href="/auth/login"
        className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-blue-500 px-4 py-3 font-medium text-white shadow transition-transform duration-200 hover:scale-[1.01] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2"
      >
        <FileSignature className="size-4" aria-hidden /> {t.cta}
      </Link>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return <span className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', className)} />{label}</span>;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/50 p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}

function ProductNotes({ product, plan }: { product: Product; plan: FinancingPlan }) {
  const t = useCopy();
  const specs = productSpecs(product);
  const solar = parseSolarAttributes(product.attributes);
  const site = solar ? solarSiteNotes(solar, { meterPhase: 'unknown', occupancy: 'unknown' }, { bankFinanced: !canCreateApplication(plan) }) : null;
  const charges = productDealFields(product).oneTimeCharges;
  const notes = [
    ...(charges > 0 ? [`${product.one_time_charges_label || 'One-time charges'}: ${rs(charges)} ${t.oneTime}`] : []),
    ...(plan.islamic_mode ? [t.islamicNote] : []),
    ...specs.notes,
    ...(site ? [...site.blockers, ...site.notes] : []),
  ];
  if (!notes.length) return null;
  return (
    <ul className="space-y-1.5 text-sm">
      {notes.map((note, index) => (
        <li key={note} className={cn(enter, 'flex gap-2')} style={{ animationDelay: `${150 + index * 60}ms` }}>
          <Info className="mt-0.5 size-4 shrink-0 text-blue-500" aria-hidden /> <bdi>{note}</bdi>
        </li>
      ))}
    </ul>
  );
}

function Requirements({ product, plan, cashPrice }: { product: Product; plan: FinancingPlan; cashPrice: Paisa }) {
  const cheques = postDatedChequesRequired(plan, cashPrice);
  const highValue = cheques > plan.post_dated_cheques_required;
  const t = useCopy();
  const items = [
    ...(plan.guarantors_required ? [t.guarantors(plan.guarantors_required)] : []),
    ...plan.documents_required,
    ...(cheques ? [t.cheques(cheques, highValue)] : []),
    ...(plan.requires_pta_approved && product.category === 'mobile' ? [t.ptaOnly] : []),
  ];
  return (
    <div key={`${product.product_id}-${plan.plan_id}`} className="rounded-xl border bg-card p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        <ClipboardCheck className="size-4 text-purple-600" aria-hidden /> {t.shopAsks}
      </div>
      <ul className="space-y-1.5 text-sm">
        {items.map((item, index) => (
          <li key={item} className={cn(enter, 'flex gap-2')} style={{ animationDelay: `${index * 60}ms` }}>
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden /> <bdi>{item}</bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

const HOW_ICONS: LucideIcon[] = [Wallet, ClipboardCheck, ShieldCheck, FileSignature];

function HowItWorks() {
  const t = useCopy();
  const steps = t.how.map(([title, text], index) => ({ icon: HOW_ICONS[index], title, text }));
  return (
    <section aria-labelledby="how" className="space-y-4">
      <h2 id="how" className="text-center text-lg font-semibold">{t.howTitle}</h2>
      <div className="relative overflow-hidden">
      <div aria-hidden className="absolute left-[12.5%] right-[12.5%] top-6 hidden h-0.5 origin-left bg-gradient-to-r from-purple-600 via-blue-500 to-emerald-500 sm:block motion-safe:animate-in motion-safe:fade-in motion-safe:duration-1000" />
      <ol className="relative grid gap-4 sm:grid-cols-4">
        {steps.map(({ icon: Icon, title, text }, index) => (
          <li key={title} className={cn(enter, 'relative flex flex-col items-center text-center')} style={{ animationDelay: `${index * 120}ms` }}>
            <span className="z-10 flex size-12 items-center justify-center rounded-full border-4 border-background bg-gradient-to-br from-purple-600 to-blue-500 text-white shadow">
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="mt-2 font-medium">{title}</div>
            <p className="text-sm text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
      </div>
    </section>
  );
}
