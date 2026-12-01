/**
 * Contract Application Form Component
 *
 * Quotes installment applications with the `installments-v1` engine
 * (integer paisa, zero-charge or fixed-markup, explicit first due date) and
 * records them as pending. Approval stays disabled until financing terms are
 * signed off (see `@/lib/feature-flags`).
 *
 * @module components/contracts/ContractApplicationForm
 */

'use client';

import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { contractSchema, type ContractFormData } from '@/lib/validations/contract';
import { useCreateContract } from '@/hooks/use-contracts';
import { useCustomers } from '@/hooks/use-customers';
import { useGuarantors } from '@/hooks/use-guarantors';
import {
  createQuote,
  formatPkr,
  parsePkr,
  type QuoteErrorCode,
  type QuoteResult,
} from '@/lib/domain/installments';
import { financingTermsApproved } from '@/lib/feature-flags';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';

interface ContractApplicationFormProps {
  onSuccess?: () => void;
}

type QuoteInputs = Pick<ContractFormData,
  'product_price' | 'down_payment' | 'method' | 'fixed_charge' | 'total_months' | 'first_due_date'>;

const QUOTE_ERROR_MESSAGES: Record<QuoteErrorCode, string> = {
  INVALID_AMOUNT: 'Enter valid amounts (up to 2 decimals).',
  DOWN_PAYMENT_EXCEEDS_PRICE: 'Down payment cannot exceed the product price.',
  CASH_SALE: 'Nothing is left to finance; record this as a cash sale instead.',
  INVALID_COUNT: 'Total months must be a whole number between 1 and 60.',
  COUNT_EXCEEDS_PRINCIPAL: 'The financed amount is too small for that many installments.',
  CHARGE_NOT_ALLOWED: 'Zero-charge plans cannot include a fixed charge.',
  CHARGE_REQUIRED: 'Enter the fixed charge for a fixed-markup plan.',
  CHARGE_EXCEEDS_LIMIT: 'The fixed charge exceeds the allowed limit (50% of the financed amount).',
  INVALID_METHOD: 'Choose a financing method.',
  INVALID_FREQUENCY: 'Unsupported payment frequency.',
  INVALID_DATE: 'Choose a valid first due date.',
};

/** Quote from the current inputs; null while required inputs are incomplete. */
export function quoteFromInputs(values: Partial<QuoteInputs>): QuoteResult | null {
  const cashPrice = parsePkr(values.product_price);
  const downPayment = parsePkr(values.down_payment ?? 0);
  const fixedCharge = values.method === 'fixed_markup' ? parsePkr(values.fixed_charge ?? 0) : 0;
  if (cashPrice === null || downPayment === null || fixedCharge === null) return null;
  if (!values.method || !values.first_due_date || !Number.isFinite(values.total_months)) return null;

  return createQuote({
    cashPrice,
    downPayment,
    method: values.method,
    fixedCharge,
    installmentCount: values.total_months as number,
    frequency: 'monthly',
    firstDueDate: values.first_due_date,
  });
}

const quoteErrorMessages = (result: Extract<QuoteResult, { ok: false }>) =>
  [...new Set(result.errors.map((error) => QUOTE_ERROR_MESSAGES[error.code]))];

export function ContractApplicationForm({ onSuccess }: ContractApplicationFormProps) {
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');

  const { data: customers } = useCustomers();
  const { data: guarantors } = useGuarantors(selectedCustomerId || null);
  const createContract = useCreateContract();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    control,
    setValue,
    setError,
  } = useForm<ContractFormData>({
    resolver: zodResolver(contractSchema),
    defaultValues: {
      product_name: '',
      product_price: 0,
      down_payment: 0,
      method: 'zero_charge',
      fixed_charge: 0,
      total_months: 12,
      first_due_date: '',
    },
  });

  const [productPrice, downPayment, method, fixedCharge, totalMonths, firstDueDate, guarantorId] = useWatch({
    control,
    name: ['product_price', 'down_payment', 'method', 'fixed_charge', 'total_months', 'first_due_date', 'guarantor_id'],
  });
  const quoteResult = quoteFromInputs({
    product_price: productPrice,
    down_payment: downPayment,
    method,
    fixed_charge: fixedCharge,
    total_months: totalMonths,
    first_due_date: firstDueDate,
  });
  const quote = quoteResult?.ok ? quoteResult.quote : null;

  const onSubmit = async (data: ContractFormData) => {
    if (!selectedCustomerId) {
      alert('Please select a customer');
      return;
    }

    // Re-quote from resolver-validated inputs, never a stale preview.
    const result = quoteFromInputs(data);
    if (!result?.ok) {
      setError('root', {
        message: result ? quoteErrorMessages(result).join(' ') : 'Check the payment plan inputs before submitting.',
      });
      return;
    }

    try {
      // The contracts table predates the engine: it has no charge, final-payment
      // or schedule columns, so the quote snapshot is not persisted yet. That is
      // one reason approval stays behind the financing-terms flag.
      await createContract.mutateAsync({
        customer_id: selectedCustomerId,
        guarantor_id: data.guarantor_id || null,
        product_name: data.product_name,
        product_price: result.quote.input.cashPrice / 100,
        down_payment: result.quote.input.downPayment / 100,
        interest_rate: 0,
        monthly_installment: result.quote.regularInstallment / 100,
        total_months: data.total_months,
      });

      onSuccess?.();
    } catch (error) {
      console.error('Error creating contract:', error);
      alert('Failed to create contract. Please try again.');
    }
  };

  const selectedCustomer = customers?.find((c) => c.customer_id === selectedCustomerId);
  const debtToIncomeRatio = quote && selectedCustomer?.monthly_income
    ? (quote.regularInstallment / 100 / selectedCustomer.monthly_income) * 100
    : null;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {!financingTermsApproved && (
        <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          Financing terms are awaiting finance/legal sign-off. Applications are saved as pending and
          cannot be approved yet.
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="customer_id">
          Customer <span className="text-destructive">*</span>
        </Label>
        <Select
          value={selectedCustomerId}
          onValueChange={(value) => {
            setSelectedCustomerId(value);
            setValue('customer_id', value, { shouldValidate: true });
            setValue('guarantor_id', null);
          }}
        >
          <SelectTrigger id="customer_id">
            <SelectValue placeholder="Select a customer" />
          </SelectTrigger>
          <SelectContent>
            {customers?.map((customer) => (
              <SelectItem key={customer.customer_id} value={customer.customer_id}>
                {customer.full_name} - ID ending {customer.cnic_number.slice(-4)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.customer_id && (
          <p className="text-sm text-destructive">{errors.customer_id.message}</p>
        )}
      </div>

      {selectedCustomerId && (
        <div className="space-y-2">
          <Label htmlFor="guarantor_id">Guarantor (Optional)</Label>
          <Select
            value={guarantorId || 'none'}
            onValueChange={(value) => setValue('guarantor_id', value === 'none' ? null : value)}
          >
            <SelectTrigger id="guarantor_id">
              <SelectValue placeholder="Select a guarantor (optional)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              {guarantors?.map((guarantor) => (
                <SelectItem key={guarantor.guarantor_id} value={guarantor.guarantor_id}>
                  {guarantor.full_name} - {guarantor.relationship_to_customer || 'Guarantor'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="product_name">
            Product Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="product_name"
            {...register('product_name')}
            placeholder="Samsung Galaxy S24"
            aria-invalid={errors.product_name ? 'true' : 'false'}
          />
          {errors.product_name && (
            <p className="text-sm text-destructive">{errors.product_name.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="product_price">
            Product Price (PKR) <span className="text-destructive">*</span>
          </Label>
          <Input
            id="product_price"
            type="number"
            step="0.01"
            {...register('product_price', { valueAsNumber: true })}
            placeholder="150000"
            aria-invalid={errors.product_price ? 'true' : 'false'}
          />
          {errors.product_price && (
            <p className="text-sm text-destructive">{errors.product_price.message}</p>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="down_payment">Down Payment (PKR)</Label>
          <Input
            id="down_payment"
            type="number"
            step="0.01"
            {...register('down_payment', { valueAsNumber: true })}
            placeholder="30000"
            aria-invalid={errors.down_payment ? 'true' : 'false'}
          />
          {errors.down_payment && (
            <p className="text-sm text-destructive">{errors.down_payment.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="method">Financing Method</Label>
          <Select
            value={method}
            onValueChange={(value) => {
              setValue('method', value as ContractFormData['method']);
              if (value === 'zero_charge') setValue('fixed_charge', 0);
            }}
          >
            <SelectTrigger id="method">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="zero_charge">Zero charge</SelectItem>
              <SelectItem value="fixed_markup">Fixed markup</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {method === 'fixed_markup' && (
          <div className="space-y-2">
            <Label htmlFor="fixed_charge">Fixed Charge (PKR)</Label>
            <Input
              id="fixed_charge"
              type="number"
              step="0.01"
              {...register('fixed_charge', { valueAsNumber: true })}
              placeholder="10000"
              aria-invalid={errors.fixed_charge ? 'true' : 'false'}
            />
            {errors.fixed_charge && (
              <p className="text-sm text-destructive">{errors.fixed_charge.message}</p>
            )}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="total_months">
            Total Months <span className="text-destructive">*</span>
          </Label>
          <Input
            id="total_months"
            type="number"
            {...register('total_months', { valueAsNumber: true })}
            placeholder="12"
            aria-invalid={errors.total_months ? 'true' : 'false'}
          />
          {errors.total_months && (
            <p className="text-sm text-destructive">{errors.total_months.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="first_due_date">
            First Due Date <span className="text-destructive">*</span>
          </Label>
          <Input
            id="first_due_date"
            type="date"
            {...register('first_due_date')}
            aria-invalid={errors.first_due_date ? 'true' : 'false'}
          />
          {errors.first_due_date && (
            <p className="text-sm text-destructive">{errors.first_due_date.message}</p>
          )}
        </div>
      </div>

      {quoteResult && !quoteResult.ok && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
          {quoteErrorMessages(quoteResult).map((message) => <li key={message}>{message}</li>)}
        </ul>
      )}

      {quote && (
        <Card>
          <CardHeader>
            <CardTitle>Payment Plan Preview</CardTitle>
            <CardDescription>Quote {quote.calculationVersion}; amounts are exact to the paisa</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex justify-between">
              <span>Financed Principal:</span>
              <span className="font-medium">{formatPkr(quote.principal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Fixed Charge:</span>
              <span className="font-medium">{formatPkr(quote.charge)}</span>
            </div>
            <div className="flex justify-between">
              <span>Monthly Installment:</span>
              <span className="font-medium">{formatPkr(quote.regularInstallment)}</span>
            </div>
            {quote.finalInstallment !== quote.regularInstallment && (
              <div className="flex justify-between">
                <span>Final Installment:</span>
                <span className="font-medium">{formatPkr(quote.finalInstallment)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Total Payable (incl. down payment):</span>
              <span className="font-medium">{formatPkr(quote.totalPayable)}</span>
            </div>
            <div className="flex justify-between">
              <span>Schedule:</span>
              <span className="font-medium">
                {quote.schedule[0].dueDate} → {quote.schedule[quote.schedule.length - 1].dueDate}
              </span>
            </div>
            {debtToIncomeRatio !== null && (
              <div className="flex justify-between pt-2 border-t">
                <span>Debt-to-Income Ratio:</span>
                <span
                  className={`font-medium ${
                    debtToIncomeRatio > 40 ? 'text-red-600' : 'text-green-600'
                  }`}
                >
                  {debtToIncomeRatio.toFixed(2)}%
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}

      <div className="flex justify-end gap-2 pt-4">
        <Button type="submit" disabled={isSubmitting || !selectedCustomerId || !quote}>
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Creating...
            </>
          ) : (
            'Create Application'
          )}
        </Button>
      </div>
    </form>
  );
}
