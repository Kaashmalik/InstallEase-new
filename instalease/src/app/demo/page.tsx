/**
 * Public product demo: the installment calculator on an illustrative demo
 * catalogue. No sign-in, no data saved.
 *
 * @module app/demo
 */
import type { Metadata } from 'next';
import { InstallmentDemo } from '@/components/demo/InstallmentDemo';

export const metadata: Metadata = {
  title: 'InstalEase demo',
  description: 'See how InstalEase quotes phones, bikes, appliances and solar systems on installments.',
};

export default function DemoPage() {
  return <InstallmentDemo />;
}
