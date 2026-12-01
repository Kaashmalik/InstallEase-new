/**
 * Solar installation tracking: survey → installation → net metering →
 * handover. Mirrors the checks in `solar_installations` (status needs its
 * date; dates in order; closed installations never reopen).
 */

import { isTubewell, type SolarAttributes } from './solar';

export const INSTALL_STATUSES = [
  'survey_pending', 'surveyed', 'installing', 'installed',
  'net_metering_applied', 'net_metering_approved', 'handed_over', 'cancelled',
] as const;
export type InstallStatus = (typeof INSTALL_STATUSES)[number];

export const INSTALL_STATUS_LABELS: Record<InstallStatus, string> = {
  survey_pending: 'Site survey pending',
  surveyed: 'Site surveyed',
  installing: 'Installation in progress',
  installed: 'Installed',
  net_metering_applied: 'Net metering applied',
  net_metering_approved: 'Net metering approved',
  handed_over: 'Handed over',
  cancelled: 'Cancelled',
};

export interface SolarInstallation {
  installation_id: string;
  contract_id: string;
  status: InstallStatus;
  survey_date: string | null;
  installed_date: string | null;
  net_metering_applied_date: string | null;
  net_metering_approved_date: string | null;
  handed_over_date: string | null;
  net_metering_reference: string | null;
  customer_note: string | null;
  updated_at: string;
}

export type InstallDates = Pick<SolarInstallation,
  'survey_date' | 'installed_date' | 'net_metering_applied_date' | 'net_metering_approved_date' | 'handed_over_date'>;

/** The date each status needs. */
export const STATUS_DATE: Partial<Record<InstallStatus, keyof InstallDates>> = {
  surveyed: 'survey_date',
  installing: 'survey_date',
  installed: 'installed_date',
  net_metering_applied: 'net_metering_applied_date',
  net_metering_approved: 'net_metering_approved_date',
  handed_over: 'handed_over_date',
};

/** Steps that apply to a system: net metering only for systems that include it (never tubewells). */
export function installSteps(specs: SolarAttributes | null): InstallStatus[] {
  const netMetering = !!specs && specs.net_metering_included && !isTubewell(specs);
  return INSTALL_STATUSES.filter((status) =>
    status !== 'cancelled' && (netMetering || !status.startsWith('net_metering')));
}

export const isClosed = (status: InstallStatus) => status === 'handed_over' || status === 'cancelled';

/** Problems with a proposed update, in plain language; empty when it can be saved. */
export function installationIssues(
  current: InstallStatus | null,
  next: InstallStatus,
  dates: InstallDates,
  today: string,
): string[] {
  const issues: string[] = [];
  if (current && isClosed(current) && next !== current) issues.push('This installation is closed and cannot change status.');
  // Same rules as the solar_installations_status_dates constraint.
  const needs: [boolean, keyof InstallDates, string][] = [
    [next === 'surveyed' || next === 'installing', 'survey_date', 'Enter the survey date.'],
    [['installed', 'net_metering_applied', 'net_metering_approved', 'handed_over'].includes(next), 'installed_date', 'Enter the installed date.'],
    [next === 'net_metering_applied' || next === 'net_metering_approved', 'net_metering_applied_date', 'Enter the date net metering was applied for.'],
    [next === 'net_metering_approved', 'net_metering_approved_date', 'Enter the net metering approval date.'],
    [next === 'handed_over', 'handed_over_date', 'Enter the handover date.'],
  ];
  for (const [applies, field, message] of needs) if (applies && !dates[field]) issues.push(message);
  const ordered: (keyof InstallDates)[] = ['survey_date', 'installed_date', 'net_metering_applied_date', 'net_metering_approved_date'];
  for (let i = 1; i < ordered.length; i++) {
    const before = dates[ordered[i - 1]];
    const after = dates[ordered[i]];
    if (before && after && after < before) issues.push('Dates must be in order: survey, installation, net metering.');
  }
  for (const value of Object.values(dates)) {
    if (value && value > today && next !== 'survey_pending') {
      issues.push('Dates cannot be in the future.');
      break;
    }
  }
  return [...new Set(issues)];
}
