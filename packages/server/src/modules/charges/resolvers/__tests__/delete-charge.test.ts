import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { deleteCharges } from '../../helpers/delete-charges.helper.js';
import { isChargeEmpty } from '../../helpers/delete-empty-charges.helper.js';
import { ChargeDiscussionsProvider } from '../../providers/charge-discussions.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { chargesResolvers } from '../charges.resolver.js';

/**
 * `Mutation.deleteCharge` refuses a charge that still holds anything.
 *
 * It used to count only transactions and documents, so a charge still holding misc expenses (or
 * salary records, business trip employee payments, …) passed the check and then either lost those
 * records' charge or failed on their foreign key. It now asks the shared `isChargeEmpty`.
 *
 * A charge's own discussions go with it only when the caller says how many: the count is what the
 * delete removed, inside the transaction that also deletes the charge.
 */

vi.mock('../../helpers/delete-charges.helper.js', () => ({
  deleteCharges: vi.fn(),
}));

vi.mock('../../helpers/delete-empty-charges.helper.js', () => ({
  isChargeEmpty: vi.fn(),
}));

const CHARGE_ID = 'cc000000-0000-4000-8000-000000000001';

const TRANSACTION_CLIENT = { name: 'transaction client' };
const deleteChargeDiscussions = vi.fn();
const transaction = vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(TRANSACTION_CLIENT));

function context({ chargeExists = true }: { chargeExists?: boolean } = {}) {
  const injector = {
    get: (token: unknown) => {
      if (token === TenantAwareDBClient) {
        return { transaction };
      }
      if (token === ChargeDiscussionsProvider) {
        return { deleteChargeDiscussions };
      }
      if (token === ChargesProvider) {
        return {
          getChargeByIdLoader: {
            load: vi.fn().mockResolvedValue(chargeExists ? { id: CHARGE_ID } : undefined),
          },
        };
      }
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { injector } as never;
}

const deleteCharge = chargesResolvers.Mutation!.deleteCharge as unknown as (
  parent: unknown,
  args: { chargeId: string; discussionsToDelete?: number | null },
  context: unknown,
) => Promise<boolean>;

describe('Mutation.deleteCharge', () => {
  beforeEach(() => {
    vi.mocked(deleteCharges).mockReset().mockResolvedValue(undefined);
    vi.mocked(isChargeEmpty).mockReset();
    deleteChargeDiscussions.mockReset().mockResolvedValue(0);
    transaction.mockClear();
  });

  it('deletes an empty charge', async () => {
    vi.mocked(isChargeEmpty).mockResolvedValue(true);

    await expect(deleteCharge(null, { chargeId: CHARGE_ID }, context())).resolves.toBe(true);
    expect(deleteCharges).toHaveBeenCalledWith([CHARGE_ID], expect.anything());
  });

  it('lets the user dismiss the stock distributions a charge books by deleting it', async () => {
    vi.mocked(isChargeEmpty).mockResolvedValue(true);

    await deleteCharge(null, { chargeId: CHARGE_ID }, context());

    expect(isChargeEmpty).toHaveBeenCalledWith(CHARGE_ID, expect.anything(), {
      dismissSecurityExecutions: true,
      deleteDiscussions: true,
    });
  });

  it('deletes the charge’s discussions with it, in one transaction, given their number', async () => {
    vi.mocked(isChargeEmpty).mockResolvedValue(true);
    deleteChargeDiscussions.mockResolvedValue(3);

    await expect(
      deleteCharge(null, { chargeId: CHARGE_ID, discussionsToDelete: 3 }, context()),
    ).resolves.toBe(true);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(deleteChargeDiscussions).toHaveBeenCalledWith(CHARGE_ID, TRANSACTION_CLIENT);
    expect(deleteCharges).toHaveBeenCalledWith([CHARGE_ID], expect.anything());
  });

  it.each([
    ['without a number', undefined, /discussionsToDelete was not given/],
    ['with null', null, /discussionsToDelete was not given/],
    ['with a wrong number', 2, /discussionsToDelete was 2/],
  ])('refuses a charge with discussions %s, and states the number', async (_, given, stated) => {
    vi.mocked(isChargeEmpty).mockResolvedValue(true);
    deleteChargeDiscussions.mockResolvedValue(3);

    const refusal = deleteCharge(
      null,
      { chargeId: CHARGE_ID, discussionsToDelete: given },
      context(),
    );

    await expect(refusal).rejects.toMatchObject({
      message: expect.stringMatching(stated),
      extensions: { code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions: 3 },
    });
    await expect(refusal).rejects.toThrow(/has 3 discussions of its own/);
    // thrown inside the transaction, so the discussions it deleted are rolled back
    expect(deleteCharges).not.toHaveBeenCalled();
  });

  it('refuses a number given for a charge with no discussions', async () => {
    vi.mocked(isChargeEmpty).mockResolvedValue(true);

    await expect(
      deleteCharge(null, { chargeId: CHARGE_ID, discussionsToDelete: 1 }, context()),
    ).rejects.toMatchObject({
      extensions: { code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions: 0 },
    });
    expect(deleteCharges).not.toHaveBeenCalled();
  });

  it('refuses a charge that still holds records', async () => {
    vi.mocked(isChargeEmpty).mockResolvedValue(false);

    await expect(deleteCharge(null, { chargeId: CHARGE_ID }, context())).rejects.toThrow(
      /has linked/,
    );
    expect(deleteCharges).not.toHaveBeenCalled();
    expect(deleteChargeDiscussions).not.toHaveBeenCalled();
  });

  it('refuses a missing charge', async () => {
    vi.mocked(isChargeEmpty).mockResolvedValue(true);

    await expect(
      deleteCharge(null, { chargeId: CHARGE_ID }, context({ chargeExists: false })),
    ).rejects.toThrow(/not found/);
    expect(deleteCharges).not.toHaveBeenCalled();
  });
});
