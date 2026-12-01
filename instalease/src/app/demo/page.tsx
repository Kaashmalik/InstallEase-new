/**
 * Public product demo: the installment calculator on an illustrative demo
 * catalogue. No sign-in, no data saved. `?lang=ur` opens it in Urdu.
 *
 * @module app/demo
 */
import type { Metadata } from 'next';
import { InstallmentDemo } from '@/components/demo/InstallmentDemo';
import { parseDemoLang } from '@/components/demo/demo-copy';

export const metadata: Metadata = {
  title: 'QistPay demo',
  description: 'See how QistPay quotes phones, bikes, appliances and solar systems on installments.',
};

export default async function DemoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { lang } = await searchParams;
  return <InstallmentDemo initialLang={parseDemoLang(lang)} />;
}
