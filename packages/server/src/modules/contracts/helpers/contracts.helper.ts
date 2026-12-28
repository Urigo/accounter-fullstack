import { format } from 'date-fns';
import type {
  BillingCycle,
  ContractIssueBlocker,
  Product,
  SubscriptionPlan,
} from '../../../__generated__/types.js';
import {
  addMonthsToTimelessDate,
  getTimelessDateYear,
  timelessDateStringToLocalDate,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { parseStoredClientIntegrations } from '../../financial-entities/helpers/clients.helper.js';
import type { IGetContractsByIdsResult } from '../types.js';

export function normalizeSubscriptionPlan(raw?: string | null): SubscriptionPlan | null {
  if (!raw) {
    return null;
  }
  switch (raw.toLocaleLowerCase()) {
    case 'enterprise':
      return 'ENTERPRISE';
    case 'pro':
      return 'PRO';
    default:
      throw new Error(`Unknown subscription plan: ${raw}`);
  }
}

export function getSubscriptionPlanName(plan: SubscriptionPlan): string {
  switch (plan) {
    case 'ENTERPRISE':
      return 'Enterprise License';
    case 'PRO':
      return 'Pro Plan';
    default:
      throw new Error(`Unknown subscription plan: ${plan}`);
  }
}

export function normalizeProduct(raw?: string | null): Product | null {
  if (!raw) {
    return null;
  }
  switch (raw.toLocaleLowerCase()) {
    case 'hive':
      return 'HIVE';
    case 'stellate':
      return 'STELLATE';
    default:
      throw new Error(`Unknown product: ${raw}`);
  }
}

export function getProductName(product: Product): string {
  switch (product) {
    case 'HIVE':
      return 'GraphQL Hive';
    case 'STELLATE':
      return 'Stellate';
    default:
      throw new Error(`Unknown product: ${product}`);
  }
}

export function normalizeBillingCycle(raw: string): BillingCycle {
  switch (raw.toLocaleLowerCase()) {
    case 'monthly':
      return 'MONTHLY';
    case 'annual':
      return 'ANNUAL';
    default:
      throw new Error(`Unknown billing cycle: ${raw}`);
  }
}

/** What a year of the contract is worth, in its currency. */
export function contractAnnualValue({
  amount,
  billing_cycle,
}: Pick<IGetContractsByIdsResult, 'amount' | 'billing_cycle'>): number {
  return normalizeBillingCycle(billing_cycle) === 'MONTHLY' ? amount * 12 : amount;
}

/**
 * Why `convertContractToDraft` would refuse the contract, if it would. `integrations` is the
 * client's stored column; undefined when the business is not a client.
 */
export function contractIssueBlocker(
  contract: Pick<IGetContractsByIdsResult, 'product' | 'plan'>,
  integrations: unknown,
): ContractIssueBlocker | null {
  if (!parseStoredClientIntegrations(integrations)?.greenInvoiceId) {
    return 'CLIENT_NOT_IN_GREEN_INVOICE';
  }
  if (!contract.product) {
    return 'MISSING_PRODUCT';
  }
  return contract.plan ? null : 'MISSING_PLAN';
}

/**
 * Builds the document description for a contract-generated document.
 *
 * - Monthly contracts keep the billed month description (e.g. "… - May 2026").
 * - Annual contracts use the contract's start & end dates (e.g.
 *   "… January 15th, 2025 → January 14th, 2026").
 */
export function buildContractDocumentDescription(
  contract: IGetContractsByIdsResult,
  issueMonth: TimelessDateString,
): string {
  const productPlanName = `${getProductName(normalizeProduct(contract.product ?? '')!)} ${getSubscriptionPlanName(normalizeSubscriptionPlan(contract.plan ?? '')!)}`;

  if (normalizeBillingCycle(contract.billing_cycle) === 'ANNUAL') {
    const start = format(timelessDateStringToLocalDate(contract.start_date), 'MMMM do, yyyy');
    const end = format(timelessDateStringToLocalDate(contract.end_date), 'MMMM do, yyyy');
    return `${productPlanName} ${start} → ${end}`;
  }

  // When no issue month is given, bill the tenant's previous month.
  const billedMonth = issueMonth ?? addMonthsToTimelessDate(todayTimelessDate(), -1);
  const year = getTimelessDateYear(billedMonth);
  // local midnight of the day, read back with local-time `format`: the same calendar day
  const month = format(timelessDateStringToLocalDate(billedMonth), 'MMMM');
  return `${productPlanName} - ${month} ${year}`;
}
