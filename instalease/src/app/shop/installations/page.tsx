'use client';

/**
 * Staff page: solar and tubewell installation tracking.
 *
 * @module app/shop/installations
 */
import Link from 'next/link';
import { InstallationTracker } from '@/components/solar/InstallationTracker';

export default function InstallationsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
      <Link href="/dashboard" className="text-sm text-muted-foreground hover:underline">← Dashboard</Link>
      <InstallationTracker />
    </div>
  );
}
