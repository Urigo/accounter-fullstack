import type { Injector } from 'graphql-modules';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import type { AdminContext } from '../types.js';

export type TaxPayableAccountsSource = 'SORT_CODE' | 'ADMIN_CONTEXT';

export interface TaxPayableAccounts {
  /** The accounts the tax payable is read from */
  accountIds: string[];
  source: TaxPayableAccountsSource;
  /** The tax authority's sort code: the balance-sheet line of the tax payable */
  sortCode: number | null;
  /**
   * The accounts of that line that belong to the tax payable: every business and tax category of
   * the business on the sort code, less the other authorities the admin context names (VAT, social
   * security, withholding on salaries and dividends). Without a sort code: the tax authority.
   */
  lineAccountIds: string[];
  /** Other authorities on the same sort code, left out of the line */
  otherAuthorityIds: string[];
}

/** The admin context's other authorities, which may share the tax authority's sort code */
function otherAuthorityIdsOf(adminContext: AdminContext): Set<string> {
  const { authorities, salaries, dividends } = adminContext;
  return new Set(
    [
      authorities.vatBusinessId,
      authorities.inputVatTaxCategoryId,
      authorities.outputVatTaxCategoryId,
      authorities.propertyOutputVatTaxCategoryId,
      authorities.socialSecurityBusinessId,
      salaries.taxDeductionsBusinessId,
      dividends.dividendWithholdingTaxBusinessId,
    ].filter((id): id is string => !!id && id !== authorities.taxBusinessId),
  );
}

/**
 * The accounts that make up the corporate tax payable of the admin context's business. By default
 * every account on the tax authority's sort code, since the tax payable is that balance-sheet line
 * (a year-end charge can split it between the tax authority and a tax category of its own). The
 * admin context's `taxPayableAccountIds`, when set, overrides the default.
 */
export async function resolveTaxPayableAccounts(
  injector: Injector,
  adminContext: AdminContext,
): Promise<TaxPayableAccounts> {
  const { taxBusinessId, taxPayableAccountIds } = adminContext.authorities;
  const entities = await injector.get(FinancialEntitiesProvider).getAllFinancialEntities();
  const sortCode = entities.find(entity => entity.id === taxBusinessId)?.sort_code ?? null;
  const otherAuthorities = otherAuthorityIdsOf(adminContext);

  const onSortCode =
    sortCode == null
      ? []
      : entities.filter(
          entity =>
            entity.sort_code === sortCode &&
            (entity.id === taxBusinessId || entity.owner_id === adminContext.ownerId) &&
            (entity.type === 'business' || entity.type === 'tax_category'),
        );
  const lineAccountIds =
    sortCode == null
      ? [taxBusinessId]
      : [
          taxBusinessId,
          ...onSortCode
            .map(entity => entity.id)
            .filter(id => id !== taxBusinessId && !otherAuthorities.has(id)),
        ];

  return {
    accountIds: taxPayableAccountIds ?? lineAccountIds,
    source: taxPayableAccountIds ? 'ADMIN_CONTEXT' : 'SORT_CODE',
    sortCode,
    lineAccountIds,
    otherAuthorityIds: onSortCode.map(entity => entity.id).filter(id => otherAuthorities.has(id)),
  };
}
