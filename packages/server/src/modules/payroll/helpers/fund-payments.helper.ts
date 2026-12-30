import type { FundPayment } from './payroll-forms.js';

/** The columns of a bank transaction that say how a fund was paid. */
export interface FundTransaction {
  business_id: string | null;
  amount: string | number;
  /** `YYYY-MM-DD` */
  event_date: string;
  debit_date: string | null;
  source_reference: string | null;
  is_fee: boolean | null;
}

/**
 * How the transactions of a salary charge paid the funds: the transfer to the fund itself, or else
 * the one transfer to all of them (`batchedFundsBusinessId`). Null for a fund that neither paid.
 */
export function fundPaymentsOf(
  transactions: readonly FundTransaction[],
  batchedFundsBusinessId: string | null,
): (fundId: string) => FundPayment | null {
  const paymentTo = (businessId: string | null): FundPayment | null => {
    const transfer = transactions.find(
      ({ business_id, amount, is_fee }) =>
        business_id !== null && business_id === businessId && !is_fee && Number(amount) < 0,
    );
    return transfer
      ? {
          date: transfer.debit_date ?? transfer.event_date,
          reference: transfer.source_reference?.trim() || null,
        }
      : null;
  };
  return fundId => paymentTo(fundId) ?? paymentTo(batchedFundsBusinessId);
}
