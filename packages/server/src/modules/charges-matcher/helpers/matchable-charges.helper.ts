import type { Injector } from 'graphql-modules';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { getChargeType } from '../../charges/helpers/charge-type.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';

/**
 * Charge types that pair bank / card transactions with documents. Every other type (a credit card
 * company's monthly debit, a bank deposit, a securities trade, a transfer between own accounts,
 * salaries, VAT, a conversion) never gets an invoice of its own, so it neither waits for a match
 * nor is a candidate for one. A whitelist keeps a new charge type out until it is added here.
 */
const MATCHABLE_CHARGE_TYPES = new Set<ChargeTypeEnum>([
  ChargeTypeEnum.Common,
  ChargeTypeEnum.BusinessTrip,
]);

/**
 * Keep the charges whose type pairs transactions with documents
 *
 * The type is the resolved one (the charge's `__typename`), not the stored `type` column: that
 * column is empty for most charges, whose type follows from their businesses and accounts. Pass
 * rows of the charges list, which carry what the derivation needs, so it reads nothing more.
 *
 * @param charges - Charge rows, in any order
 * @param injector - The operation's injector
 * @returns The matchable charges, in their original order
 */
export async function filterMatchableCharges<TCharge extends IGetChargesByIdsResult>(
  charges: readonly TCharge[],
  injector: Injector,
): Promise<TCharge[]> {
  const types = await Promise.all(
    charges.map(charge =>
      getChargeType(charge, injector).catch((error: unknown) => {
        // A charge whose type cannot be told stays in: hiding it could hide a real match
        console.error(`Failed to determine the type of charge ${charge.id}:`, error);
        return ChargeTypeEnum.Common;
      }),
    ),
  );
  return charges.filter((_, index) => MATCHABLE_CHARGE_TYPES.has(types[index]));
}
