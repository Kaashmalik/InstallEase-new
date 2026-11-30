/**
 * Payment status landing page for browsers returning from a gateway.
 * A browser redirect is never payment evidence, so no state here says "paid".
 *
 * @module app/payment-status/[status]/page
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const content = {
  pending: {
    title: 'Payment confirmation pending',
    description:
      'The payment provider returned you here. Your shop will confirm the payment once it is reconciled; do not pay again in the meantime.',
  },
  failed: {
    title: 'Payment not completed',
    description:
      'The provider reported that this payment did not complete. If money left your account, contact your shop with the reference below.',
  },
} as const;

type Status = keyof typeof content;

export default async function PaymentStatusPage({
  params,
  searchParams,
}: {
  params: Promise<{ status: string }>;
  searchParams: Promise<{ ref?: string | string[] }>;
}) {
  const { status } = await params;
  if (!(status in content)) notFound();
  const { title, description } = content[status as Status];
  const { ref } = await searchParams;
  const reference = typeof ref === 'string' && /^[\w-]{1,64}$/.test(ref) ? ref : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4 dark:bg-gray-950">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle role="status">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {reference && (
            <p className="text-sm">
              Reference: <span className="font-mono">{reference}</span>
            </p>
          )}
          <Button asChild className="w-full">
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
