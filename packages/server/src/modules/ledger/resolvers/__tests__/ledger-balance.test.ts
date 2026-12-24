import type { GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import { ledgerGenerationByCharge } from '../../helpers/ledger-by-charge-type.helper.js';
import { ledgerResolvers } from '../ledger.resolver.js';

vi.mock('../../helpers/ledger-by-charge-type.helper.js', () => ({
  ledgerGenerationByCharge: vi.fn(),
}));

/**
 * `Ledger.balance`: a generated ledger brings the balance its charge type's generator worked out.
 * A stored ledger, as `Charge.ledger` loads it, brings none, so the field generates the charge's
 * ledger to get one. It used to work the balance out from the stored records with rules of its
 * own, which threw for bank-deposit, foreign-securities, credit-card-bank and financial charges.
 */

type BalanceResolver = (
  parent: Record<string, unknown>,
  args: Record<string, never>,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
) => Promise<unknown>;

const resolveBalance = (ledgerResolvers.Ledger as unknown as { balance: BalanceResolver }).balance;

const charge = {
  id: '00000000-0000-4000-8000-0000000000c1',
  type: 'BANK_DEPOSIT',
} as IGetChargesByIdsResult;
const adminContext = { ownerId: 'owner', ledgerLock: undefined };
const context = {
  injector: {
    get: () => ({
      getVerifiedAdminContext: async () => adminContext,
      adminContextByOwnerIdLoader: { load: async () => null },
    }),
  },
} as unknown as GraphQLModules.Context;
const info = {} as GraphQLResolveInfo;

const balance = (isBalanced: boolean) => ({
  isBalanced,
  unbalancedEntities: [],
  balanceSum: 0,
  financialEntities: [],
});

describe('Ledger.balance', () => {
  beforeEach(() => {
    vi.mocked(ledgerGenerationByCharge).mockReset();
  });

  it('answers the balance a generated ledger carries, without generating again', async () => {
    const generatedBalance = balance(true);
    const result = await resolveBalance(
      { records: [], charge, balance: generatedBalance, errors: [] },
      {},
      context,
      info,
    );
    expect(result).toBe(generatedBalance);
    expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
  });

  it('generates the ledger of a stored one, writing nothing, and answers its balance', async () => {
    const generatedBalance = balance(false);
    vi.mocked(ledgerGenerationByCharge).mockResolvedValue({
      records: [],
      charge,
      balance: generatedBalance,
      errors: [],
    });
    const result = await resolveBalance({ records: [], charge, errors: [] }, {}, context, info);
    expect(result).toBe(generatedBalance);
    expect(ledgerGenerationByCharge).toHaveBeenCalledWith(
      charge,
      { insertLedgerRecordsIfNotExists: false },
      context,
      info,
    );
  });

  it('answers no balance when generating the ledger fails', async () => {
    vi.mocked(ledgerGenerationByCharge).mockResolvedValue({
      __typename: 'CommonError',
      message: 'Failed to generate ledger records',
    });
    const result = await resolveBalance({ records: [], charge, errors: [] }, {}, context, info);
    expect(result).toBeNull();
  });

  it('generates nothing for a charge of another business than the one the request works in', async () => {
    const result = await resolveBalance(
      { records: [], charge: { ...charge, owner_id: 'another-owner' }, errors: [] },
      {},
      context,
      info,
    );
    expect(result).toBeNull();
    expect(ledgerGenerationByCharge).not.toHaveBeenCalled();
  });
});
