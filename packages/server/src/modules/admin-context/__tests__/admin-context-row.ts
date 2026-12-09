import type { IGetAdminContextsResult } from '../types.js';

/**
 * A `businesses_admin` row as the admin context queries return it: an admin business with an
 * admin context, so every setting a context requires is set (to a placeholder id). Tests override
 * what they look at.
 */
export function adminContextRow(
  overrides: Partial<Record<keyof IGetAdminContextsResult, unknown>> & { id: string },
): Record<string, unknown> {
  const placeholder = '00000000-0000-0000-0000-00000000c0de';
  return {
    owner_id: overrides.id,
    default_local_currency: 'ILS',
    default_fiat_currency_for_crypto_conversions: 'USD',
    locality: 'ISR',
    registration_date: null,
    initial_accounter_year: null,
    securities_context: {},
    default_tax_category_id: placeholder,
    vat_business_id: placeholder,
    input_vat_tax_category_id: placeholder,
    output_vat_tax_category_id: placeholder,
    tax_business_id: placeholder,
    tax_expenses_tax_category_id: placeholder,
    social_security_business_id: placeholder,
    exchange_rate_tax_category_id: placeholder,
    income_exchange_rate_tax_category_id: placeholder,
    exchange_rate_revaluation_tax_category_id: placeholder,
    fee_tax_category_id: placeholder,
    general_fee_tax_category_id: placeholder,
    fine_tax_category_id: placeholder,
    untaxable_gifts_tax_category_id: placeholder,
    balance_cancellation_tax_category_id: placeholder,
    development_foreign_tax_category_id: placeholder,
    development_local_tax_category_id: placeholder,
    expenses_to_pay_tax_category_id: placeholder,
    expenses_in_advance_tax_category_id: placeholder,
    income_to_collect_tax_category_id: placeholder,
    salary_excess_expenses_tax_category_id: placeholder,
    ...overrides,
  };
}
