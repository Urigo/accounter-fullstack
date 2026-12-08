/**
 * Breakdown contract types of Deel's own fees. Their rows may carry a worker's `contract_id`, but
 * they are not that worker's cost and their contractor fields are blank or placeholders.
 */
const FEE_CONTRACT_TYPES: readonly string[] = [
  'payment_processing_fee',
  'eor_management_fee',
  'ic_contract_fees',
  'unknown',
];

/**
 * Deel's mobility (immigration and relocation) services, such as a worker's visa. Deel bills them on
 * the worker's contract, but they are a service Deel sells the company, not the worker's pay, so they
 * are booked as Deel fees. Deel names them by product (`mobility_subscription_service_fee`, ...), so
 * they are matched by prefix.
 */
const MOBILITY_CONTRACT_TYPE_PREFIXES: readonly string[] = ['mobility', 'immigration'];

export function isFeeContractType(contractType: string | null | undefined): boolean {
  if (!contractType) {
    return false;
  }
  return (
    FEE_CONTRACT_TYPES.includes(contractType) ||
    MOBILITY_CONTRACT_TYPE_PREFIXES.some(prefix => contractType.startsWith(prefix))
  );
}
