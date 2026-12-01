import { beforeAll, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { InstallmentDemo } from '@/components/demo/InstallmentDemo';
import { isPublicRoute } from '@/lib/auth/routes';

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {},
    }),
  });
});

const tab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
const product = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('public installment demo', () => {
  it('is reachable without signing in', () => {
    expect(isPublicRoute('/demo')).toBe(true);
  });

  it('quotes the Redmi from the shop price list by default', () => {
    render(<InstallmentDemo />);
    expect(screen.getByRole('tab', { name: /Mobiles/, selected: true })).toBeTruthy();
    expect(screen.getByText('Monthly qist')).toBeTruthy();
    expect(screen.getByText('PTA-approved handset only')).toBeTruthy();
  });

  it('asks for cheques on a high-value appliance and shows appliance notes', () => {
    render(<InstallmentDemo />);
    tab(/Appliances/);
    product(/9 kg front-load/);
    fireEvent.click(screen.getByRole('button', { name: /Appliance dealer/ }));
    expect(screen.getByText(/2 post-dated cheques \(items above the high-value limit\)/)).toBeTruthy();
    product(/Room air cooler/);
    expect(screen.getByText(/AC-only model/)).toBeTruthy();
    expect(screen.queryByText(/post-dated cheque/)).toBeNull();
  });

  it('describes solar tubewells and offers only the tubewell plan', () => {
    render(<InstallmentDemo />);
    tab(/Solar tubewell/);
    product(/10 HP submersible/);
    expect(screen.getAllByText(/10 HP submersible AC pump, 10 kW panels, VFD included/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Solar tubewell \(2% per month flat\)/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Solar easy installments/ })).toBeNull();
    expect(screen.getByText('Land record (fard) or lease agreement')).toBeTruthy();
  });

  it('offers farmers a harvest plan paid every 6 months', () => {
    render(<InstallmentDemo />);
    tab(/Solar tubewell/);
    product(/10 HP submersible/);
    fireEvent.click(screen.getByRole('button', { name: /Tubewell harvest plan/ }));
    expect(screen.getByText('Qist after each harvest')).toBeTruthy();
    const tenures = screen.getByText('Tenure').parentElement as HTMLElement;
    expect(within(tenures).getByRole('button', { name: /4 harvests/ })).toBeTruthy();
    expect(screen.getByText(/paid every 6 months after harvest/)).toBeTruthy();
  });

  it('marks partner-bank solar plans as estimates', () => {
    render(<InstallmentDemo />);
    tab(/Solar home/);
    product(/5 kW hybrid/);
    fireEvent.click(screen.getByRole('button', { name: /partner bank/ }));
    expect(screen.getByText(/Bank plan: an estimate only/)).toBeTruthy();
    const tenures = screen.getByText('Tenure').parentElement as HTMLElement;
    expect(within(tenures).getByRole('button', { name: /60 mo/ })).toBeTruthy();
  });

  it('switches to Urdu, right-to-left, and keeps the shareable link', () => {
    render(<InstallmentDemo />);
    fireEvent.click(screen.getByRole('button', { name: 'اردو میں دیکھیں' }));
    expect(screen.getByText('ماہانہ قسط')).toBeTruthy();
    expect(screen.getByText('دکان یہ مانگے گی')).toBeTruthy();
    expect(screen.getByText('صرف PTA سے منظور شدہ موبائل')).toBeTruthy();
    expect(document.querySelector('[dir="rtl"][lang="ur"]')).toBeTruthy();
    expect(window.location.search).toBe('?lang=ur');
    fireEvent.click(screen.getByRole('button', { name: 'View in English' }));
    expect(screen.getByText('Monthly qist')).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('opens in Urdu from the link', () => {
    render(<InstallmentDemo initialLang="ur" />);
    expect(screen.getByRole('tab', { name: /موبائل/, selected: true })).toBeTruthy();
  });
});
