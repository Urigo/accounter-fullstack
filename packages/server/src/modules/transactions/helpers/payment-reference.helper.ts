/** An invoice the owner issued, as looked up by its number. */
export type IssuedInvoice = {
  debtor_id: string | null;
  total_amount: number | null;
  currency_code: string | null;
};

/** Shorter numbers in a payment's text are dates, counts and codes more often than invoices. */
const MIN_INVOICE_NUMBER_LENGTH = 4;

/**
 * The numbers in a payment's text that could be an invoice's, e.g. `10234` in
 * `Payment from ACME | RMR*IV*10234**1500`.
 */
export function extractInvoiceNumbers(description: string): string[] {
  const numbers = description.match(/\d+/g) ?? [];
  return [...new Set(numbers.filter(number => number.length >= MIN_INVOICE_NUMBER_LENGTH))];
}

/**
 * The customer whose invoice a payment names: the one debtor of the named invoices that are of the
 * payment's exact amount and currency. Null when there is none, or more than one.
 */
export function matchCustomerByInvoice(
  payment: { amount: number; currency: string },
  invoices: readonly IssuedInvoice[],
): string | null {
  const customerIds = new Set<string>();
  for (const invoice of invoices) {
    if (
      invoice.debtor_id &&
      invoice.total_amount != null &&
      invoice.currency_code === payment.currency &&
      Math.abs(invoice.total_amount - payment.amount) < 0.005
    ) {
      customerIds.add(invoice.debtor_id);
    }
  }
  const [customerId] = customerIds;
  return customerIds.size === 1 && customerId ? customerId : null;
}
