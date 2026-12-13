import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import {
  accountantApprovalResolvers,
  MAX_CHARGES_APPROVAL_UPDATES,
} from '../accountant-approval.resolver.js';

/**
 * `Mutation.batchUpdateChargesAccountantApproval` sets one accountant status on many charges in
 * one statement. It validates the whole list before writing, so a bad id leaves every charge as it
 * was.
 */

const A = 'cc000000-0000-4000-8000-00000000000a';
const B = 'cc000000-0000-4000-8000-00000000000b';
const C = 'cc000000-0000-4000-8000-00000000000c';

type Result =
  | { __typename: 'CommonError'; message: string }
  | { charges: Array<{ id: string; accountant_status: string }> };

const batchUpdate = accountantApprovalResolvers.Mutation!
  .batchUpdateChargesAccountantApproval as unknown as (
  parent: unknown,
  args: { chargeIds: string[]; approvalStatus: string },
  context: unknown,
) => Promise<Result>;

function setup({ existingIds = [A, B, C] }: { existingIds?: string[] } = {}) {
  const loadMany = vi.fn(async (ids: string[]) =>
    ids.map(id => (existingIds.includes(id) ? { id } : new Error('not found'))),
  );
  const batchUpdateAccountantApproval = vi.fn(
    async (params: { chargeIds: string[]; accountantStatus: string }) =>
      // the statement returns rows in table order, not input order
      params.chargeIds
        .map(id => ({ id, accountant_status: params.accountantStatus }))
        .reverse(),
  );
  const injector = {
    get: (token: unknown) => {
      if (token === ChargesProvider) {
        return { getChargeByIdLoader: { loadMany }, batchUpdateAccountantApproval };
      }
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { context: { injector } as never, loadMany, batchUpdateAccountantApproval };
}

describe('Mutation.batchUpdateChargesAccountantApproval', () => {
  it('sets the status on every charge in one statement', async () => {
    const { context, batchUpdateAccountantApproval } = setup();

    await batchUpdate(null, { chargeIds: [A, B, C], approvalStatus: 'APPROVED' }, context);

    expect(batchUpdateAccountantApproval).toHaveBeenCalledTimes(1);
    expect(batchUpdateAccountantApproval).toHaveBeenCalledWith({
      chargeIds: [A, B, C],
      accountantStatus: 'APPROVED',
    });
  });

  it('returns the charges in the order they were listed, each once', async () => {
    const { context, batchUpdateAccountantApproval } = setup();

    const result = await batchUpdate(
      null,
      { chargeIds: [A, B, A], approvalStatus: 'PENDING' },
      context,
    );

    expect(batchUpdateAccountantApproval).toHaveBeenCalledWith({
      chargeIds: [A, B],
      accountantStatus: 'PENDING',
    });
    expect('charges' in result && result.charges).toEqual([
      { id: A, accountant_status: 'PENDING' },
      { id: B, accountant_status: 'PENDING' },
    ]);
  });

  it.each([
    ['an empty list', [], /No charges provided/],
    [
      'too many charges',
      Array.from(
        { length: MAX_CHARGES_APPROVAL_UPDATES + 1 },
        (_, i) => `cc000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      ),
      /Too many charges/,
    ],
    ['a charge that does not exist', [A, 'cc000000-0000-4000-8000-0000000000ff'], /not found/],
  ])('refuses %s without writing anything', async (_label, chargeIds, message) => {
    const { context, batchUpdateAccountantApproval } = setup();

    const result = await batchUpdate(null, { chargeIds, approvalStatus: 'APPROVED' }, context);

    expect(result).toMatchObject({ __typename: 'CommonError', message: expect.stringMatching(message) });
    expect(batchUpdateAccountantApproval).not.toHaveBeenCalled();
  });

  it('reports a failed write as a CommonError', async () => {
    const { context, batchUpdateAccountantApproval } = setup();
    batchUpdateAccountantApproval.mockRejectedValueOnce(new Error('db down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await batchUpdate(null, { chargeIds: [A], approvalStatus: 'APPROVED' }, context);

    expect(result).toEqual({
      __typename: 'CommonError',
      message: 'Error updating charges accountant approval',
    });
  });
});
