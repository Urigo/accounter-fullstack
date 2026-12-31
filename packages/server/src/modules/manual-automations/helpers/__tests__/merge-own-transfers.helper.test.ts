import { describe, expect, it } from 'vitest';
import type {
  OwnTransfer,
  OwnTransferCandidate,
} from '../../../transactions/helpers/own-transfer.helper.js';
import { buildOwnTransferPlans } from '../merge-own-transfers.helper.js';

/** A withdrawal of 980 that arrived as 972.50, with the bank's fee of 7.50 in the deposit's charge. */
function transfer(
  withdrawal: string,
  deposit: string,
  overrides: Partial<OwnTransferCandidate> = {},
): OwnTransfer {
  const candidate: OwnTransferCandidate = {
    withdrawal_id: withdrawal,
    withdrawal_charge_id: `charge-${withdrawal}`,
    withdrawal_business_id: null,
    withdrawal_origin: 'PAYONEER',
    withdrawal_reference: `ref-${withdrawal}`,
    withdrawal_description: 'Withdrawal to bank',
    withdrawal_date: '2024-03-04',
    withdrawal_amount: '-980.00',
    currency: 'USD',
    withdrawal_charge_main_transactions: 1,
    deposit_id: deposit,
    deposit_charge_id: `charge-${deposit}`,
    deposit_business_id: null,
    deposit_origin: 'POALIM',
    deposit_description: 'Transfer EXAMPLE SOF',
    deposit_date: '2024-03-06',
    deposit_amount: '972.50',
    deposit_charge_fees: '7.50',
    deposit_charge_main_transactions: 1,
    has_documents: false,
    ...overrides,
  };
  return {
    candidate,
    withdrawalId: withdrawal,
    withdrawalChargeId: candidate.withdrawal_charge_id,
    withdrawalCounterpartyId: 'bank',
    depositId: deposit,
    depositChargeId: candidate.deposit_charge_id,
    depositCounterpartyId: 'wallet',
  };
}

const nothing = { plans: [], equalTransfers: [], counterparties: [], skipped: [] };

describe('buildOwnTransferPlans', () => {
  it('merges the deposit into the withdrawal and sets both counterparties', () => {
    expect(buildOwnTransferPlans([transfer('w1', 'd1')])).toEqual({
      plans: [
        {
          reference: 'ref-w1',
          baseChargeId: 'charge-w1',
          chargeIdsToMerge: ['charge-d1'],
          counterparties: [
            { transactionId: 'w1', businessId: 'bank' },
            { transactionId: 'd1', businessId: 'wallet' },
          ],
        },
      ],
      equalTransfers: [],
      counterparties: [],
      skipped: [],
    });
  });

  it('merges a deposit that arrived in full', () => {
    const { plans } = buildOwnTransferPlans([
      transfer('w1', 'd1', { deposit_amount: '980.00', deposit_charge_fees: '0' }),
    ]);

    expect(plans).toHaveLength(1);
  });

  it.each([
    ['the fee is not in the charge yet', { deposit_charge_fees: '0' }],
    ['the charge holds the fee of another transfer too', { deposit_charge_fees: '15.00' }],
    ['a charge has a document', { has_documents: true }],
  ])('changes nothing when %s', (_, overrides) => {
    expect(buildOwnTransferPlans([transfer('w1', 'd1', overrides)])).toEqual(nothing);
  });

  it('merges the pair that agrees to the cent over one that is only close', () => {
    const { plans, skipped } = buildOwnTransferPlans([
      transfer('w1', 'd1'),
      transfer('w1', 'd2', { deposit_amount: '960.00' }),
    ]);

    expect(plans.map(plan => plan.chargeIdsToMerge)).toEqual([['charge-d1']]);
    expect(skipped).toEqual([]);
  });

  it('sets the counterparties of transfers it cannot tell to be equal, and leaves the merge to a person', () => {
    const { plans, counterparties, skipped } = buildOwnTransferPlans([
      transfer('w1', 'd1'),
      transfer('w1', 'd2'),
      transfer('w2', 'd1'),
      transfer('w2', 'd2'),
    ]);

    expect(plans).toEqual([]);
    expect(counterparties).toEqual([
      { transactionId: 'w1', businessId: 'bank' },
      { transactionId: 'd1', businessId: 'wallet' },
      { transactionId: 'd2', businessId: 'wallet' },
      { transactionId: 'w2', businessId: 'bank' },
    ]);
    expect(skipped).toHaveLength(2);
    expect(skipped[0]).toContain('"ref-w1" of 2024-03-04 (-980.00 USD)');
  });

  it('only fills the missing counterparties of a transfer that is merged already', () => {
    const merged = { withdrawal_charge_id: 'one', deposit_charge_id: 'one' };

    expect(
      buildOwnTransferPlans([transfer('w1', 'd1', { ...merged, withdrawal_business_id: 'bank' })]),
    ).toEqual({ ...nothing, counterparties: [{ transactionId: 'd1', businessId: 'wallet' }] });
  });

  describe('with locked ledger records', () => {
    const frozen = (...ids: string[]) => new Set(ids.map(id => `charge-${id}`));
    const holding = (details: Record<string, { isDescribed?: true; isTagged?: true }>) =>
      new Map(
        Object.entries(details).map(([id, detail]) => [
          `charge-${id}`,
          { transactions: [], isDescribed: false, isTagged: false, ...detail },
        ]),
      );

    it.each([
      ['withdrawal', 'w1', 'd1'],
      ['deposit', 'd1', 'w1'],
    ])('keeps the charge of the %s when that one has them', (_, kept, merged) => {
      const { plans } = buildOwnTransferPlans([transfer('w1', 'd1')], new Map(), frozen(kept));

      expect(plans).toMatchObject([
        { baseChargeId: `charge-${kept}`, chargeIdsToMerge: [`charge-${merged}`] },
      ]);
    });

    it('changes nothing when both charges have them', () => {
      expect(
        buildOwnTransferPlans([transfer('w1', 'd1')], new Map(), frozen('w1', 'd1')),
      ).toEqual(nothing);
    });

    it.each([
      ['the only description', 'w1', { d1: { isDescribed: true } }],
      ['one of two descriptions', 'd1', { w1: { isDescribed: true }, d1: { isDescribed: true } }],
      ['tags', 'd1', { w1: { isTagged: true } }],
      ['tags of the deposit', 'w1', { d1: { isTagged: true } }],
    ] as const)('leaves the merge to a person when it would lose %s', (_, kept, details) => {
      const { plans, skipped } = buildOwnTransferPlans(
        [transfer('w1', 'd1')],
        holding(details),
        frozen(kept),
      );

      expect(plans).toEqual([]);
      expect(skipped).toEqual([
        expect.stringContaining('the other one has a description or tags'),
      ]);
    });

    it('merges when only the charge that is kept has a description and tags', () => {
      const { plans, skipped } = buildOwnTransferPlans(
        [transfer('w1', 'd1')],
        holding({ d1: { isDescribed: true, isTagged: true } }),
        frozen('d1'),
      );

      expect(plans).toMatchObject([{ baseChargeId: 'charge-d1', chargeIdsToMerge: ['charge-w1'] }]);
      expect(skipped).toEqual([]);
    });

    it('does not take a transfer for the only fit because the other one cannot be merged', () => {
      // w1 fits d1 and d2, and only d1 can still be merged into it
      const { plans, counterparties, skipped } = buildOwnTransferPlans(
        [transfer('w1', 'd1'), transfer('w1', 'd2')],
        new Map(),
        frozen('w1', 'd2'),
      );

      expect(plans).toEqual([]);
      // only the open charge gets its counterparty
      expect(counterparties).toEqual([{ transactionId: 'd1', businessId: 'wallet' }]);
      expect(skipped).toHaveLength(1);
    });

    it('sets no counterparty in a merged charge that has them', () => {
      const merged = { withdrawal_charge_id: 'one', deposit_charge_id: 'one' };

      expect(
        buildOwnTransferPlans([transfer('w1', 'd1', merged)], new Map(), new Set(['one'])),
      ).toEqual(nothing);
    });
  });
});
