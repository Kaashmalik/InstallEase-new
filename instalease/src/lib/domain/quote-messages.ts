import type { QuoteErrorCode, QuoteResult } from './installments';

/** Staff-facing explanations for quote engine refusals. */
export const QUOTE_ERROR_MESSAGES: Record<QuoteErrorCode, string> = {
  INVALID_AMOUNT: 'Enter valid amounts (up to 2 decimals).',
  DOWN_PAYMENT_EXCEEDS_PRICE: 'The advance cannot exceed the cash price.',
  DOWN_PAYMENT_BELOW_MINIMUM: 'The advance is below this plan\'s minimum.',
  CASH_SALE: 'Nothing is left to finance; record this as a cash sale instead.',
  INVALID_COUNT: 'Choose a tenure between 1 and 60 months.',
  COUNT_NOT_OFFERED: 'This plan does not offer that tenure.',
  COUNT_EXCEEDS_PRINCIPAL: 'The financed amount is too small for that many installments.',
  CHARGE_NOT_ALLOWED: 'Zero-charge plans cannot include a markup.',
  CHARGE_REQUIRED: 'This plan needs a markup amount.',
  CHARGE_EXCEEDS_LIMIT: 'The markup exceeds this plan\'s cap.',
  INSTALLMENT_PRICE_BELOW_CASH: 'The listed installment price is below the cash price.',
  PRICE_NOT_LISTED: 'No installment price is listed for this product and tenure.',
  INVALID_RATE: 'This plan\'s rate is not valid.',
  INVALID_ROUNDING: 'This plan\'s rounding unit is not valid.',
  ROUNDING_TOO_COARSE: 'The rounding unit is too large for this amount.',
  INVALID_METHOD: 'Unknown pricing method.',
  INVALID_FREQUENCY: 'This pricing method does not support this payment frequency.',
  INVALID_DATE: 'Choose a valid first due date.',
};

export const quoteErrorMessages = (result: Extract<QuoteResult, { ok: false }>): string[] =>
  [...new Set(result.errors.map((error) => QUOTE_ERROR_MESSAGES[error.code]))];
