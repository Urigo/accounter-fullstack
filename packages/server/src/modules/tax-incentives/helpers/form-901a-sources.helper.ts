import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { getAnnualRevenueRecords } from '../../reports/helpers/annual-revenue-data.helper.js';
import type { AnnualRevenueRecord } from '../../reports/helpers/annual-revenue.helper.js';
import { buildForm901aMarketsTable, type Form901aCompetitiveness } from './form-901a.helper.js';

/** What the form 901א markets table is built from: the year's revenue and the local currency. */
export interface Form901aSources {
  /** The year's P&L revenue records, in the local currency (`getAnnualRevenueRecords`). */
  records: AnnualRevenueRecord[];
  /** The owner's local currency code (ILS). */
  localCurrency: string;
}

/**
 * Loads what `buildForm901aMarketsTable` needs for an owner and tax year: the revenue records and
 * the owner's local currency. The one place the two reports that use the 901א tests (`report901a`
 * and form 973 field 5) load them, so they cannot disagree.
 *
 * The caller authorises the owner. The records are the only owner-scoped input, so the active-owner
 * guard of the tax computation does not apply. Throws when the owner has no admin context (no local
 * currency).
 */
export async function loadForm901aSources(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Form901aSources> {
  const [records, localCurrency] = await Promise.all([
    getAnnualRevenueRecords(injector, { ownerId, year }),
    // the report owner's own preference, resolved by id within the read scope
    injector.get(ScopeProvider).getBusinessPreference(ownerId, 'defaultLocalCurrency'),
  ]);
  if (!localCurrency) {
    throw new GraphQLError(`No admin context is set for business ${ownerId}`);
  }
  return { records, localCurrency };
}

/**
 * The form 901א competitiveness tests (s.18A(c)(1), conditions b and c) of an owner and tax year,
 * for the reports that reuse them without the rest of the markets table: form 973 field 5
 * ("בר תחרות: ישיר") takes the same answer as form 901א. The `report901a` resolver builds the table
 * from the same sources, adding the customer and market names its messages need; those names do not
 * change the tests, so they are left out here.
 */
export async function loadForm901aCompetitiveness(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Form901aCompetitiveness> {
  const { records, localCurrency } = await loadForm901aSources(injector, ownerId, year);
  return buildForm901aMarketsTable({ year, records, localCurrency }).competitiveness;
}
