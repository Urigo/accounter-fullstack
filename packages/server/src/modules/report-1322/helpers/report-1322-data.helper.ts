import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { startOfTimelessYear } from '../../../shared/helpers/timeless-date.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import { loadCompanyIdentity } from '../../reports/helpers/company-identity.helper.js';
import { loadReport1322Input } from './report-1322-input.helper.js';
import type { buildReport1322 } from './report-1322.helper.js';

/** All that forms 1322 and 1325 are computed from, but what a person chose or typed */
export type Report1322Data = Omit<Parameters<typeof buildReport1322>[0], 'settings'>;

/** Reads what the forms 1322 and 1325 of a business and year are computed from */
export async function loadReport1322Data(
  injector: Injector,
  params: { ownerId: string; year: number },
): Promise<Report1322Data> {
  const { ownerId, year } = params;
  const scope = injector.get(ScopeProvider);
  const [localCurrency, locality] = await Promise.all([
    scope.getBusinessPreference(ownerId, 'defaultLocalCurrency'),
    scope.getBusinessPreference(ownerId, 'locality'),
  ]);
  if (!localCurrency || !locality) {
    throw new GraphQLError(`No admin context is set for business ${ownerId}`);
  }
  const [input, identity, taxRate] = await Promise.all([
    loadReport1322Input(injector, { ownerId, year, localCurrency, locality }),
    loadCompanyIdentity(injector, ownerId, year),
    regularTaxRate(injector, ownerId, year),
  ]);
  return {
    ownerId,
    year,
    company: {
      name: identity.companyName ?? '',
      taxFileNumber: identity.fileNumber ?? null,
    },
    taxRate,
    input,
  };
}

/**
 * The regular corporate tax rate of the year in percent, or null when none is set. A reduced rate
 * of a preferred enterprise does not reach capital gains.
 */
async function regularTaxRate(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<number | null> {
  const row = await injector
    .get(CorporateTaxesProvider)
    .getCorporateTaxByCorporateIdAndDate(ownerId, startOfTimelessYear(year));
  const rate = row ? Number(row.original_tax_rate) : Number.NaN;
  return Number.isFinite(rate) ? rate : null;
}
