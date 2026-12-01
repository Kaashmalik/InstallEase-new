/**
 * Customers Management Page
 * 
 * Main page for managing customers with CRUD operations and OCR for CNIC.
 * 
 * @module app/customers/page
 */

'use client';

import { useState } from 'react';
import { useCustomers, useDeleteCustomer } from '@/hooks/use-customers';
import { CustomerForm } from '@/components/customers/CustomerForm';
import { PortalAccessDialog } from '@/components/customers/PortalAccessDialog';
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Plus, Edit, Trash2, Loader2, UserCheck } from 'lucide-react';

/** Roles the database allows to link or revoke portal logins. */
const PORTAL_MANAGER_ROLES = new Set(['admin', 'shop_owner', 'credit_manager']);

/**
 * Customers management page component
 * 
 * @returns {JSX.Element} Customers management UI
 */
export default function CustomersPage() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<string | null>(null);
  const [portalCustomer, setPortalCustomer] =
    useState<{ customer_id: string; full_name: string } | null>(null);
  const role = useAuthStore((state) => state.profile?.role);
  const canManagePortal = !!role && PORTAL_MANAGER_ROLES.has(role);

  const { data: customers, isLoading, error } = useCustomers();
  const deleteCustomer = useDeleteCustomer();

  const handleEdit = (customerId: string) => {
    setEditingCustomer(customerId);
    setIsDialogOpen(true);
  };

  const handleDelete = async (customerId: string) => {
    if (confirm('Are you sure you want to delete this customer?')) {
      try {
        await deleteCustomer.mutateAsync(customerId);
      } catch (error) {
        console.error('Error deleting customer:', error);
        alert('Failed to delete customer');
      }
    }
  };

  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (!open) setEditingCustomer(null);
  };

  const handleDialogClose = () => handleDialogOpenChange(false);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Error</CardTitle>
            <CardDescription>
              Failed to load customers. Please try again.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Customers</h1>
          <p className="text-muted-foreground">
            Manage your customer database
          </p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={handleDialogOpenChange}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              Add Customer
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingCustomer ? 'Edit Customer' : 'Add New Customer'}
              </DialogTitle>
              <DialogDescription>
                {editingCustomer
                  ? 'Update customer information'
                  : 'Enter customer details and upload CNIC images'}
              </DialogDescription>
            </DialogHeader>
            <CustomerForm
              customerId={editingCustomer}
              onSuccess={handleDialogClose}
            />
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Customer List</CardTitle>
          <CardDescription>
            {customers?.length || 0} customer(s) found
          </CardDescription>
        </CardHeader>
        <CardContent>
          {customers && customers.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>CNIC</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Monthly Income</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customers.map((customer) => (
                    <TableRow key={customer.customer_id}>
                      <TableCell className="font-medium">
                        {customer.full_name}
                      </TableCell>
                      <TableCell>{customer.cnic_number}</TableCell>
                      <TableCell>{customer.phone}</TableCell>
                      <TableCell>{customer.email || 'N/A'}</TableCell>
                      <TableCell>
                        {customer.monthly_income
                          ? `PKR ${customer.monthly_income.toLocaleString()}`
                          : 'N/A'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          {canManagePortal && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Portal access for ${customer.full_name}`}
                              onClick={() => setPortalCustomer(customer)}
                            >
                              <UserCheck className="h-4 w-4" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Edit ${customer.full_name}`}
                            onClick={() => handleEdit(customer.customer_id)}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${customer.full_name}`}
                            onClick={() => handleDelete(customer.customer_id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="py-8 text-center text-muted-foreground">
              No customers found. Add your first customer to get started.
            </div>
          )}
        </CardContent>
      </Card>

      {canManagePortal && (
        <PortalAccessDialog
          customer={portalCustomer}
          onOpenChange={(open) => { if (!open) setPortalCustomer(null); }}
        />
      )}
    </div>
  );
}

