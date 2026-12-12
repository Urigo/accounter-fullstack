import { Injector } from 'graphql-modules';
import type { ResolversTypes } from '../../../__generated__/types.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';

/**
 * What a charge is missing: counterparty, documents, transactions, description, tags, VAT or tax
 * category, in that order.
 *
 * The rule lives in one place, the `accounter_schema.charges_missing_info` Postgres function
 * (packages/migrations), which the missing-info filter of the charges list reads too. A change to
 * the rule is a new migration that replaces the function. Calls in one request are batched into one
 * query and cached per charge (`ChargesProvider.getMissingInfoByChargeIdLoader`), and a charges
 * list filtered by missing info hands over what it already worked out.
 */
export const validateCharge = async (
  charge: Pick<IGetChargesByIdsResult, 'id'>,
  injector: Injector,
): Promise<ResolversTypes['ValidationData']> => {
  const missingInfo = await injector
    .get(ChargesProvider)
    .getMissingInfoByChargeIdLoader.load(charge.id);
  return {
    isValid: missingInfo.length === 0,
    missingInfo,
  };
};

/**
 * Drops a charge's cached missing info, for a caller that changed what it is computed from (say,
 * linked one of its bank transactions to a card statement) and returns the charge in the same
 * request.
 */
export function forgetChargeValidation(injector: Injector, chargeId: string): void {
  injector.get(ChargesProvider).getMissingInfoByChargeIdLoader.clear(chargeId);
}
