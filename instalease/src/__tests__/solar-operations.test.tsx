import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { installationIssues, installSteps, type InstallDates } from '@/lib/domain/installations';
import { estimateSolarSize, parseSolarAttributes, solarSiteNotes, type SolarAttributes } from '@/lib/domain/solar';
import { DEMO_PRODUCTS } from '@/lib/domain/demo-scenarios';
import { parseSolarSettings } from '@/components/solar/SolarSettingsCard';
import { InstallationTracker } from '@/components/solar/InstallationTracker';
import { MyInstallationsCard } from '@/components/solar/MyInstallationsCard';
import { canAccessRoute } from '@/lib/auth/routes';

declare const jest: typeof import('@jest/globals').jest;

const mockSave = jest.fn<(data: unknown) => Promise<void>>().mockResolvedValue(undefined);
let mockRows: unknown[] = [];
let mockMine: unknown[] = [];
jest.mock('@/hooks/use-solar-operations', () => ({
  useSolarContracts: () => ({ data: mockRows, isLoading: false, error: null }),
  useSaveInstallation: () => ({ mutateAsync: (data: unknown) => mockSave(data), isPending: false }),
  useMyInstallations: () => ({ data: mockMine }),
}));

const specs = (product: { attributes: Record<string, unknown> }) => parseSolarAttributes(product.attributes) as SolarAttributes;
const noDates: InstallDates = {
  survey_date: null, installed_date: null, net_metering_applied_date: null, net_metering_approved_date: null, handed_over_date: null,
};
const TODAY = '2027-03-01';

describe('installation steps and rules', () => {
  it('includes net-metering steps only for systems that include it', () => {
    expect(installSteps(specs(DEMO_PRODUCTS.solar5kw))).toEqual([
      'survey_pending', 'surveyed', 'installing', 'installed', 'net_metering_applied', 'net_metering_approved', 'handed_over',
    ]);
    expect(installSteps(specs(DEMO_PRODUCTS.solar3kw))).toEqual(['survey_pending', 'surveyed', 'installing', 'installed', 'handed_over']);
    expect(installSteps(specs(DEMO_PRODUCTS.tubewell10hpSubmersible))).not.toContain('net_metering_applied');
  });

  it('mirrors the database checks', () => {
    expect(installationIssues(null, 'survey_pending', noDates, TODAY)).toEqual([]);
    expect(installationIssues('survey_pending', 'installed', noDates, TODAY)).toEqual(['Enter the installed date.']);
    expect(installationIssues('installed', 'net_metering_approved', { ...noDates, installed_date: '2027-02-01' }, TODAY)).toEqual([
      'Enter the date net metering was applied for.', 'Enter the net metering approval date.',
    ]);
    expect(installationIssues('surveyed', 'installed', { ...noDates, survey_date: '2027-02-10', installed_date: '2027-02-01' }, TODAY))
      .toEqual(['Dates must be in order: survey, installation, net metering.']);
    expect(installationIssues('surveyed', 'installed', { ...noDates, installed_date: '2027-04-01' }, TODAY))
      .toEqual(['Dates cannot be in the future.']);
    expect(installationIssues('handed_over', 'installed', { ...noDates, installed_date: '2027-02-01' }, TODAY))
      .toEqual(['This installation is closed and cannot change status.']);
    expect(installationIssues(null, 'survey_pending', { ...noDates, survey_date: '2027-03-15' }, TODAY)).toEqual([]); // planned survey
  });
});

describe('shop sizing settings', () => {
  it('validates the ranges the database enforces', () => {
    expect(parseSolarSettings({ tariffPerUnit: '62.5', unitsPerKwMonth: '110', pumpOversize: '1.4' }))
      .toEqual({ tariffPerUnit: 62.5, unitsPerKwMonth: 110, pumpOversize: 1.4 });
    expect(parseSolarSettings({ tariffPerUnit: '62.5', unitsPerKwMonth: '5', pumpOversize: '1.4' }))
      .toBe('Generation (units per kW per month) must be between 30 and 300.');
    expect(parseSolarSettings({ tariffPerUnit: '', unitsPerKwMonth: '110', pumpOversize: '1.4' })).toMatch(/tariff/);
  });

  it('changes the size estimate and the pump panel note', () => {
    expect(estimateSolarSize({ monthlyBill: 4_500_000 }, [], { tariffPerUnit: 62.5, unitsPerKwMonth: 110 })?.requiredKw).toBe(6.5);
    const small = { ...specs(DEMO_PRODUCTS.tubewell10hpSubmersible), system_size_kw: 6 };
    expect(solarSiteNotes(small, { meterPhase: 'unknown', occupancy: 'owner' }, { pumpOversize: 1.5 }).notes)
      .toContain('Panels (6 kW) look small for a 10 HP pump; about 11.2 kW is typical.');
  });
});

describe('installation tracker (staff)', () => {
  beforeEach(() => {
    mockSave.mockClear();
    mockRows = [
      {
        contract_id: 'c-1', product_name: '5 kW hybrid', contract_status: 'approved', created_at: null,
        customer: { full_name: 'Ali', phone: '0300' }, attributes: DEMO_PRODUCTS.solar5kw.attributes,
        installation: null,
      },
      {
        contract_id: 'c-2', product_name: '10 HP tubewell', contract_status: 'active', created_at: null,
        customer: { full_name: 'Bilal', phone: null }, attributes: DEMO_PRODUCTS.tubewell10hpSubmersible.attributes,
        installation: {
          installation_id: 'i-2', contract_id: 'c-2', status: 'surveyed', survey_date: '2026-11-20', installed_date: null,
          net_metering_applied_date: null, net_metering_approved_date: null, handed_over_date: null,
          net_metering_reference: null, customer_note: 'Pump arrives Monday', updated_at: '2026-11-20',
        },
      },
    ];
  });

  it('is for shop staff only', () => {
    expect(canAccessRoute('/shop/installations', 'sales_rep')).toBe(true);
    expect(canAccessRoute('/shop/installations', 'customer')).toBe(false);
  });

  it('lists in-progress and not-started installations with progress', () => {
    render(<InstallationTracker />);
    expect(screen.getByText('10 HP tubewell')).toBeTruthy();
    expect(screen.getByText(/Pump arrives Monday/)).toBeTruthy();
    expect(screen.queryByText('5 kW hybrid')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Not started \(1\)/ }));
    expect(screen.getByText('5 kW hybrid')).toBeTruthy();
  });

  it('blocks a status without its date, then saves', async () => {
    render(<InstallationTracker />);
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'installed' } });
    expect(screen.getByText('Enter the installed date.')).toBeTruthy();
    expect(screen.queryByLabelText('Net metering reference')).toBeNull(); // tubewell: no net metering
    fireEvent.change(screen.getByLabelText('Installed date'), { target: { value: '2026-11-25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save progress' }));
    await waitFor(() => expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
      contractId: 'c-2', status: 'installed', survey_date: '2026-11-20', installed_date: '2026-11-25',
      customer_note: 'Pump arrives Monday',
    })));
  });
});

describe('customer portal card', () => {
  it('shows progress and the shop note, including net metering once reached', () => {
    mockMine = [{
      installation_id: 'i-1', contract_id: 'c-1', status: 'net_metering_applied', survey_date: '2026-10-01',
      installed_date: '2026-10-10', net_metering_applied_date: '2026-10-15', net_metering_approved_date: null,
      handed_over_date: null, net_metering_reference: 'LESCO-123', customer_note: 'Waiting for the green meter',
      updated_at: '2026-10-15', product_name: '5 kW hybrid', attributes: {},
    }];
    render(<MyInstallationsCard />);
    expect(screen.getByText('Message from the shop: Waiting for the green meter')).toBeTruthy();
    expect(screen.getByText('Net metering reference: LESCO-123')).toBeTruthy();
    expect(screen.getByRole('listitem', { current: 'step' }).textContent).toMatch(/Net metering applied/);
  });

  it('renders nothing without installations', () => {
    mockMine = [];
    const { container } = render(<MyInstallationsCard />);
    expect(container.innerHTML).toBe('');
  });
});
