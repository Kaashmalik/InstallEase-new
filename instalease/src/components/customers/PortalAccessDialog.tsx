'use client';

/**
 * Staff control for linking a customer record to the customer's portal login
 * (PORTAL-01). Linking and revoking go through database functions that check
 * the caller's shop role; nothing here grants access by itself.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ActiveLink {
  link_id: string;
  link_source: 'staff_verified' | 'legacy_id_match';
  verified_at: string;
}

/** Map database error codes from the link/revoke functions to staff-facing text. */
export function describeLinkError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  switch (code) {
    case '22023': return 'No active customer account uses that email. Ask the customer to sign up first.';
    case '23505': return 'This customer already has a linked account. Revoke it before linking another.';
    case '42501': return 'You do not have permission to manage portal access for this customer.';
    default: return 'Something went wrong. Please try again.';
  }
}

const linkQueryKey = (customerId: string) => ['customer-account-link', customerId] as const;

export function PortalAccessDialog({
  customer,
  onOpenChange,
}: {
  customer: { customer_id: string; full_name: string } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const customerId = customer?.customer_id ?? '';

  const { data: link, isLoading } = useQuery({
    queryKey: linkQueryKey(customerId),
    enabled: !!customer,
    queryFn: async (): Promise<ActiveLink | null> => {
      const { data, error } = await supabase
        .from('customer_accounts')
        .select('link_id, link_source, verified_at')
        .eq('customer_id', customerId)
        .is('revoked_at', null)
        .maybeSingle<ActiveLink>();
      if (error) throw error;
      return data;
    },
  });

  const onDone = (text: string) => {
    setMessage(text);
    setEmail('');
    return queryClient.invalidateQueries({ queryKey: linkQueryKey(customerId) });
  };

  const linkAccount = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('link_customer_account', {
        p_customer_id: customerId,
        p_email: email.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => onDone('Account linked. The customer can now see this record in the portal.'),
    onError: (error) => setMessage(describeLinkError(error)),
  });

  const revokeAccount = useMutation({
    mutationFn: async (linkId: string) => {
      const { error } = await supabase.rpc('revoke_customer_account', { p_link_id: linkId });
      if (error) throw error;
    },
    onSuccess: () => onDone('Portal access revoked.'),
    onError: (error) => setMessage(describeLinkError(error)),
  });

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setEmail('');
      setMessage(null);
    }
    onOpenChange(open);
  };

  const busy = linkAccount.isPending || revokeAccount.isPending;

  return (
    <Dialog open={!!customer} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Portal access</DialogTitle>
          <DialogDescription>
            {customer?.full_name}: link this record only after confirming the customer&apos;s identity.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : link ? (
          <div className="space-y-3">
            <p className="text-sm">
              Linked since {new Date(link.verified_at).toLocaleDateString('en-PK')}.
            </p>
            {link.link_source === 'legacy_id_match' && (
              <p className="text-sm text-amber-700">
                This link was carried over from the old ID-matching system and was never verified by staff.
                Revoke it if it is not this customer&apos;s account.
              </p>
            )}
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => revokeAccount.mutate(link.link_id)}
            >
              {revokeAccount.isPending ? 'Revoking…' : 'Revoke access'}
            </Button>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (email.trim()) linkAccount.mutate();
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="portal-email">Customer login email</Label>
              <Input
                id="portal-email"
                type="email"
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="customer@example.com"
                required
              />
            </div>
            <Button type="submit" disabled={busy || !email.trim()}>
              {linkAccount.isPending ? 'Linking…' : 'Link account'}
            </Button>
          </form>
        )}

        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      </DialogContent>
    </Dialog>
  );
}
