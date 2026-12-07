import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { getAnnualRevenueRecords } from '../../reports/helpers/annual-revenue-data.helper.js';
import { buildForm901aMarketsTable, type Form901aCompetitiveness } from './form-901a.helper.js';

/**
 * The form 901א competitiveness tests (s.18A(c)(1), conditions b and c) of an owner and tax year,
 * for the reports that reuse them without the rest of the markets table: form 973 field 5
 * ("בר תחרות: ישיר") takes the same answer as form 901א, so it must come from the same revenue
 * records and the same `buildForm901aMarketsTable`.
 *
 * It reads the year's P&L revenue records of `ownerId` (the caller authorises the owner: the
 * records are the only owner-scoped input, so the active-owner guard of the tax computation does
 * not apply) and the owner's local currency. The `report901a` resolver does the same two loads,
 * with the customer and market names it needs for its messages; those names do not change the
 * tests, so they are left out here.
 *
 * Throws when the owner has no admin context (no local currency), as `report901a` does.
 */
export async function loadForm901aCompetitiveness(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Form901aCompetitiveness> {
  const [records, localCurrency] = await Promise.all([
    getAnnualRevenueRecords(injector, { ownerId, year }),
    injector.get(ScopeProvider).getBusinessPreference(ownerId, 'defaultLocalCurrency'),
  ]);
  if (!localCurrency) {
    throw new GraphQLError(`No admin context is set for business ${ownerId}`);
  }
  return buildForm901aMarketsTable({ year, records, localCurrency }).competitiveness;
}
