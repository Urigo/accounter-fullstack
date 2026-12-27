import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import type { AdminContext } from '../../types.js';
import { resolveTaxPayableAccounts } from '../tax-payable-accounts.helper.js';

const OWNER = 'owner-a';
const TAX_AUTHORITY = 'tax-authority';
const TAX_BALANCES = 'tax-balances-category';
const VAT_AUTHORITY = 'vat-authority';
const OTHER_OWNER_ACCOUNT = 'other-owner-account';
const ELSEWHERE = 'other-sort-code-account';

const entities = [
  { id: TAX_AUTHORITY, sort_code: 500, owner_id: OWNER, type: 'business' },
  { id: TAX_BALANCES, sort_code: 500, owner_id: OWNER, type: 'tax_category' },
  { id: VAT_AUTHORITY, sort_code: 500, owner_id: OWNER, type: 'business' },
  { id: OTHER_OWNER_ACCOUNT, sort_code: 500, owner_id: 'owner-b', type: 'tax_category' },
  { id: ELSEWHERE, sort_code: 600, owner_id: OWNER, type: 'tax_category' },
];

function injectorWith(list = entities): Injector {
  return {
    get: (token: unknown) => {
      if (token === FinancialEntitiesProvider) {
        return { getAllFinancialEntities: () => Promise.resolve(list) };
      }
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
}

function adminContext(taxPayableAccountIds: string[] | null): AdminContext {
  return {
    ownerId: OWNER,
    authorities: {
      taxBusinessId: TAX_AUTHORITY,
      taxPayableAccountIds,
      vatBusinessId: VAT_AUTHORITY,
      inputVatTaxCategoryId: 'input-vat',
      outputVatTaxCategoryId: 'output-vat',
      propertyOutputVatTaxCategoryId: null,
      socialSecurityBusinessId: 'social-security',
    },
    salaries: { taxDeductionsBusinessId: null },
    dividends: { dividendWithholdingTaxBusinessId: null },
  } as unknown as AdminContext;
}

describe('resolveTaxPayableAccounts', () => {
  it('defaults to every account of the business on the tax authority sort code, other authorities left out', async () => {
    const result = await resolveTaxPayableAccounts(injectorWith(), adminContext(null));
    expect(result).toEqual({
      accountIds: [TAX_AUTHORITY, TAX_BALANCES],
      source: 'SORT_CODE',
      sortCode: 500,
      lineAccountIds: [TAX_AUTHORITY, TAX_BALANCES],
      otherAuthorityIds: [VAT_AUTHORITY],
    });
  });

  it('takes a list set in the admin context over the default, and keeps the line', async () => {
    const result = await resolveTaxPayableAccounts(injectorWith(), adminContext([TAX_AUTHORITY]));
    expect(result.accountIds).toEqual([TAX_AUTHORITY]);
    expect(result.source).toBe('ADMIN_CONTEXT');
    expect(result.lineAccountIds).toEqual([TAX_AUTHORITY, TAX_BALANCES]);
  });

  it('falls back to the tax authority alone when it has no sort code', async () => {
    const result = await resolveTaxPayableAccounts(
      injectorWith(entities.map(entity => ({ ...entity, sort_code: null as unknown as number }))),
      adminContext(null),
    );
    expect(result).toMatchObject({
      accountIds: [TAX_AUTHORITY],
      sortCode: null,
      lineAccountIds: [TAX_AUTHORITY],
    });
  });
});
