import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { AdminContextProvider } from '../../providers/admin-context.provider.js';
import { validateTaxPayableAccounts } from '../admin-context.helper.js';

const OWNER = 'owner-a';
const TAX_AUTHORITY = 'tax-authority';

const entities: Record<string, { owner_id: string | null; type: string }> = {
  [TAX_AUTHORITY]: { owner_id: null, type: 'business' },
  'own-category': { owner_id: OWNER, type: 'tax_category' },
  'other-category': { owner_id: 'owner-b', type: 'tax_category' },
};

const injector = {
  get: (token: unknown) => {
    if (token === AdminContextProvider) {
      return {
        getVerifiedAdminContext: () =>
          Promise.resolve({ ownerId: OWNER, authorities: { taxBusinessId: TAX_AUTHORITY } }),
      };
    }
    if (token === FinancialEntitiesProvider) {
      return { getFinancialEntityByIdLoader: { load: (id: string) => Promise.resolve(entities[id]) } };
    }
    throw new Error('unexpected provider');
  },
} as unknown as Injector;

describe('validateTaxPayableAccounts', () => {
  it('accepts the business own accounts and its tax authority, whatever the authority owner', async () => {
    await expect(
      validateTaxPayableAccounts(injector, [TAX_AUTHORITY, 'own-category']),
    ).resolves.toBeUndefined();
  });

  it('refuses an account of another business, or one that does not exist', async () => {
    await expect(
      validateTaxPayableAccounts(injector, ['own-category', 'other-category', 'missing']),
    ).rejects.toThrow('ID="other-category", ID="missing"');
  });
});
