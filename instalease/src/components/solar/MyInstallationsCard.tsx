'use client';

/**
 * Customer portal: progress of the customer's solar/tubewell installations
 * and the shop's note. Renders nothing when they have none.
 */

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useMyInstallations } from '@/hooks/use-solar-operations';
import { INSTALL_STATUS_LABELS, installSteps, type InstallStatus } from '@/lib/domain/installations';
import { parseSolarAttributes } from '@/lib/domain/solar';
import { InstallationProgress } from './InstallationProgress';

/**
 * Customers cannot read the shop catalogue, so specs may be missing; show the
 * net-metering steps whenever the installation has reached or recorded them.
 */
function stepsFor(row: { status: InstallStatus; attributes: Record<string, unknown>; net_metering_applied_date: string | null }) {
  const steps = installSteps(parseSolarAttributes(row.attributes));
  if (steps.some((s) => s.startsWith('net_metering'))) return steps;
  return row.status.startsWith('net_metering') || row.net_metering_applied_date
    ? installSteps({ system_size_kw: 1, system_type: 'on_grid', net_metering_included: true, battery_included: false })
    : steps;
}

export function MyInstallationsCard() {
  const { data: installations = [] } = useMyInstallations();
  if (installations.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Solar installation</CardTitle>
        <CardDescription>Progress of your system, updated by the shop</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {installations.map((row) => (
          <div key={row.installation_id} className="space-y-2 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">{row.product_name ?? 'Solar system'}</div>
              <span className="text-sm text-muted-foreground">{INSTALL_STATUS_LABELS[row.status]}</span>
            </div>
            <InstallationProgress steps={stepsFor(row)} installation={row} />
            {row.customer_note && <p className="text-sm">Message from the shop: {row.customer_note}</p>}
            {row.net_metering_reference && (
              <p className="text-xs text-muted-foreground">Net metering reference: {row.net_metering_reference}</p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
