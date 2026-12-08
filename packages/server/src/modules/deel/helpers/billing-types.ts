/**
 * Deel invoice billing types that bill no worker: Deel's own fees (platform, management,
 * mobility and other service fees), deposits and prepaid credits. An invoice of one of these types
 * may still carry a worker's `contract_id`, but it is not that worker's cost.
 */
export const NON_WORKER_BILLING_TYPES: readonly string[] = ['FEE', 'RESERVE', 'PREPAID_BILLING'];

/**
 * Whether a Deel invoice of this billing type is a worker's cost. An invoice recorded before its
 * billing type was stored (`null`) is taken to be one, as it was before.
 */
export function billsWorker(billingType: string | null | undefined): boolean {
  return !billingType || !NON_WORKER_BILLING_TYPES.includes(billingType);
}
