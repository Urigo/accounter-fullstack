/** Deel invoice billing types that bill no worker's pay: fees, deposits and prepaid credits */
export const NON_WORKER_BILLING_TYPES: readonly string[] = ['FEE', 'RESERVE', 'PREPAID_BILLING'];

/**
 * Billing types whose invoices the ledger books to the charge's own tax category even when they
 * carry a worker's `contract_id`: Deel's own fees (platform, management, mobility and other
 * service fees) and prepaid credits. A deposit (`RESERVE`) still goes through its worker, as its
 * move to a deposits account is booked by hand from the worker's expense account.
 */
const NOT_ROUTED_TO_WORKER_BILLING_TYPES: readonly string[] = ['FEE', 'PREPAID_BILLING'];

/**
 * Whether the ledger books a Deel invoice of this billing type through the worker of its contract.
 * An invoice recorded before its billing type was stored (`null`) is, as it was before.
 */
export function billsWorker(billingType: string | null | undefined): boolean {
  return !billingType || !NOT_ROUTED_TO_WORKER_BILLING_TYPES.includes(billingType);
}
