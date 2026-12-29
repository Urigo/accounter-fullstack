import { BillingCycle, Product, SubscriptionPlan } from '@/gql/schema-types.js';
import { t } from '../i18n/index.js';

export function standardBillingCycle(billingCycle: BillingCycle): string {
  switch (billingCycle) {
    case BillingCycle.Annual:
      return t('Annual');
    case BillingCycle.Monthly:
      return t('Monthly');
    default:
      throw new Error(`Unsupported Billing Cycle: ${billingCycle}`);
  }
}
export function standardPlan(plan: SubscriptionPlan): string {
  switch (plan) {
    case SubscriptionPlan.Enterprise:
      return t('Enterprise');
    case SubscriptionPlan.Pro:
      return t('Pro');
    default:
      throw new Error(`Unsupported Subscription plan: ${plan}`);
  }
}

/** Brand names, the same in every language. */
export function productName(product: Product): string {
  switch (product) {
    case Product.Hive:
      return 'Hive';
    case Product.Stellate:
      return 'Stellate';
    default:
      throw new Error(`Unsupported product: ${product}`);
  }
}
