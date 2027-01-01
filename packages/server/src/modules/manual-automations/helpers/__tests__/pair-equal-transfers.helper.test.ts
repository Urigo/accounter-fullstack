import { describe, expect, it } from 'vitest';
import type { OwnTransfer } from '../../../transactions/helpers/own-transfer.helper.js';
import { buildOwnTransferPlans } from '../merge-own-transfers.helper.js';
import { pairEqualTransfers, type TransferCharge } from '../pair-equal-transfers.helper.js';

type Transaction = TransferCharge['transactions'][number];

function transaction(id: string, overrides: Partial<Transaction> = {}): Transaction {
  return {
    id,
    account_id: 'bank-account',
    amount: '972.50',
    currency: 'USD',
    event_date: '2024-03-05',
    debit_date: '2024-03-05',
    debit_date_override: null,
    is_fee: false,
    source_reference: `ref-${id}`,
    source_description: `Transfer ${id}`,
    ...overrides,
  };
}

const withdrawal = (id: string, overrides: Partial<Transaction> = {}) =>
  transaction(id, {
    account_id: 'wallet-account',
    amount: '-980.00',
    event_date: '2024-03-04',
    debit_date: '2024-03-04',
    source_description: 'Withdrawal to bank',
    ...overrides,
  });

const fee = (id: string, overrides: Partial<Transaction> = {}) =>
  transaction(id, { amount: '-7.50', is_fee: true, ...overrides });

/** Each charge is named after its first transaction. */
function charges(...contents: Transaction[][]): Map<string, TransferCharge> {
  return new Map(
    contents.map(transactions => [
      `charge-${transactions[0].id}`,
      { transactions, isDescribed: false, isTagged: false },
    ]),
  );
}

function describeCharges(chargeById: Map<string, TransferCharge>, ...ids: string[]) {
  return new Map(
    [...chargeById].map(([id, charge]) => [id, { ...charge, isDescribed: ids.includes(id) }]),
  );
}

/** Every withdrawal with every deposit, as the query pairs transfers of similar amounts. */
function allPairs(
  chargeById: ReadonlyMap<string, TransferCharge>,
  overrides: Partial<OwnTransfer['candidate']> = {},
): OwnTransfer[] {
  const sides = [...chargeById].map(([chargeId, { transactions }]) => ({
    chargeId,
    main: transactions[0],
    fees: transactions.slice(1).reduce((sum, { amount }) => sum - Number(amount), 0),
  }));
  const isWithdrawal = ({ main }: (typeof sides)[number]) => Number(main.amount) < 0;
  return sides.filter(isWithdrawal).flatMap(w =>
    sides
      .filter(side => !isWithdrawal(side))
      .map(d => ({
        withdrawalId: w.main.id,
        withdrawalChargeId: w.chargeId,
        withdrawalCounterpartyId: 'bank',
        depositId: d.main.id,
        depositChargeId: d.chargeId,
        depositCounterpartyId: 'wallet',
        candidate: {
          withdrawal_id: w.main.id,
          withdrawal_charge_id: w.chargeId,
          withdrawal_business_id: null,
          withdrawal_origin: 'PAYONEER',
          withdrawal_reference: w.main.source_reference,
          withdrawal_description: w.main.source_description,
          withdrawal_date: w.main.event_date,
          withdrawal_amount: w.main.amount,
          currency: w.main.currency,
          withdrawal_charge_main_transactions: 1,
          deposit_id: d.main.id,
          deposit_charge_id: d.chargeId,
          deposit_business_id: null,
          deposit_origin: 'POALIM',
          deposit_description: d.main.source_description,
          deposit_date: d.main.event_date,
          deposit_amount: d.main.amount,
          deposit_charge_fees: String(d.fees),
          deposit_charge_main_transactions: 1,
          has_documents: false,
          ...overrides,
        },
      })),
  );
}

function pair(chargeById: ReadonlyMap<string, TransferCharge>) {
  return pairEqualTransfers(allPairs(chargeById), chargeById).map(({ pairs, feeMoves }) => ({
    pairs: pairs.map(({ withdrawalId, depositId }) => `${withdrawalId}-${depositId}`),
    feeMoves: feeMoves.map(
      ({ transactionId, fromChargeId, toChargeId }) =>
        `${transactionId}: ${fromChargeId} > ${toChargeId}`,
    ),
  }));
}

describe('pairEqualTransfers', () => {
  it('pairs in the numeric order of the references', () => {
    expect(
      pair(
        charges(
          [withdrawal('w1', { source_reference: '1000' })],
          [withdrawal('w2', { source_reference: '999' })],
          [transaction('d1', { source_reference: '20' }), fee('f1')],
          [transaction('d2', { source_reference: '3' }), fee('f2')],
        ),
      ),
    ).toEqual([{ pairs: ['w2-d2', 'w1-d1'], feeMoves: expect.any(Array) }]);
  });

  it('gives each deposit one fee when one has them all', () => {
    expect(
      pair(
        charges(
          [withdrawal('w1')],
          [withdrawal('w2')],
          [withdrawal('w3')],
          [transaction('d1')],
          [transaction('d2'), fee('f1'), fee('f2'), fee('f3')],
          [transaction('d3')],
        ),
      ),
    ).toEqual([
      {
        pairs: ['w1-d1', 'w2-d2', 'w3-d3'],
        feeMoves: ['f1: charge-d2 > charge-d1', 'f3: charge-d2 > charge-d3'],
      },
    ]);
  });

  it("orders the fees by the payer's reference, which can have a line break in it", () => {
    expect(
      pair(
        charges(
          [withdrawal('w1')],
          [withdrawal('w2')],
          [transaction('d1')],
          [
            transaction('d2'),
            fee('f1', { source_description: 'Swift Fee: EXAMPLE /ROC/5002///URI/WITHDRAWAL' }),
            fee('f2', { source_description: 'Swift Fee: EXAMPLE WITHDRAWAL /ROC/50\n01' }),
          ],
        ),
      ),
    ).toEqual([{ pairs: ['w1-d1', 'w2-d2'], feeMoves: ['f2: charge-d2 > charge-d1'] }]);
  });

  it.each([
    ['arrived in full without fees', '980.00', []],
    ['arrived in full, with the fee charged on top', '980.00', ['f1', 'f2']],
  ])('pairs transfers that %s', (_, amount, fees) => {
    expect(
      pair(
        charges(
          [withdrawal('w1')],
          [withdrawal('w2')],
          [transaction('d1', { amount }), ...fees.slice(0, 1).map(id => fee(id))],
          [transaction('d2', { amount }), ...fees.slice(1).map(id => fee(id))],
        ),
      ),
    ).toEqual([{ pairs: ['w1-d1', 'w2-d2'], feeMoves: [] }]);
  });

  describe('leaves a group alone when', () => {
    const w1 = [withdrawal('w1')];
    const w2 = [withdrawal('w2')];
    const d1 = [transaction('d1'), fee('f1')];
    const d2 = [transaction('d2'), fee('f2')];

    it.each<[string, Transaction[][]]>([
      ['a deposit has not arrived yet', [w1, w2, d1]],
      ['another withdrawal fits too', [w1, w2, [withdrawal('w3')], d1, d2]],
      ['the withdrawals are of two days', [w1, [withdrawal('w2', { event_date: '2024-03-05' })], d1, d2]],
      ['the withdrawals are described differently', [w1, [withdrawal('w2', { source_description: 'Withdrawal | rent' })], d1, d2]],
      ['the withdrawals cost different fees', [w1, [...w2, fee('p2')], d1, d2]],
      ['the deposits are of two days', [w1, w2, d1, [transaction('d2', { event_date: '2024-03-06' }), fee('f2')]]],
      ['a debit date was corrected', [w1, w2, d1, [transaction('d2', { debit_date_override: '2024-03-06' }), fee('f2')]]],
      ['the deposits are on two accounts', [w1, w2, d1, [transaction('d2', { account_id: 'other' }), fee('f2')]]],
      ['the amounts differ', [w1, w2, d1, [transaction('d2', { amount: '972.40' }), fee('f2')]]],
      ['a fee is missing', [w1, w2, d1, [transaction('d2')]]],
      ['no fee explains what is missing', [w1, w2, [transaction('d1')], [transaction('d2')]]],
      ['there is a fee too many', [w1, w2, d1, [...d2, fee('f3')]]],
      ['the fees are not what is missing', [w1, w2, [transaction('d1'), fee('f1', { amount: '-5.00' })], [transaction('d2'), fee('f2', { amount: '-5.00' })]]],
      ['the fees are in another currency', [w1, w2, [transaction('d1'), fee('f1', { currency: 'EUR' })], [transaction('d2'), fee('f2', { currency: 'EUR' })]]],
      ['it is a single transfer', [w1, d1]],
    ])('%s', (_, contents) => {
      expect(pair(charges(...contents))).toEqual([]);
    });

    it('one of its charges has a document', () => {
      const chargeById = charges(w1, w2, d1, d2);
      const [first, ...others] = allPairs(chargeById);
      const documented = {
        ...first,
        candidate: { ...first.candidate, has_documents: true },
      };

      expect(pairEqualTransfers([documented, ...others], chargeById)).toEqual([]);
    });

    it('a withdrawal and a deposit do not fit', () => {
      const chargeById = charges(w1, w2, d1, d2);

      expect(pairEqualTransfers(allPairs(chargeById).slice(1), chargeById)).toEqual([]);
    });

    it('people described charges on both sides', () => {
      const chargeById = charges(w1, w2, d1, d2);

      expect(pair(describeCharges(chargeById, 'charge-w1', 'charge-w2'))).toHaveLength(1);
      expect(pair(describeCharges(chargeById, 'charge-w1', 'charge-d2'))).toEqual([]);
    });
  });
});

describe('buildOwnTransferPlans, with equal transfers', () => {
  it('plans their merges and their fees apart from the certain ones, and skips nothing', () => {
    const chargeById = charges(
      [withdrawal('w1')],
      [withdrawal('w2')],
      [withdrawal('w3', { amount: '-985.00' })],
      [transaction('d1')],
      [transaction('d2'), fee('f1'), fee('f2')],
      [transaction('d3', { amount: '977.50' }), fee('f3')],
    );

    const result = buildOwnTransferPlans(allPairs(chargeById), chargeById);

    expect(result.plans.map(plan => plan.chargeIdsToMerge)).toEqual([['charge-d3']]);
    expect(result.equalTransfers).toEqual([
      {
        feeMoves: [{ transactionId: 'f1', fromChargeId: 'charge-d2', toChargeId: 'charge-d1' }],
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
          expect.objectContaining({ baseChargeId: 'charge-w2', chargeIdsToMerge: ['charge-d2'] }),
        ],
        notes: [
          expect.stringContaining('"ref-w1", "ref-w2" of 2024-03-04 (-980.00 USD each)'),
          expect.stringContaining('bank fees'),
        ],
      },
    ]);
    expect(result.counterparties).toEqual([]);
    expect(result.skipped).toEqual([]);
  });

  it('leaves equal transfers to a person when what their charges hold is not known', () => {
    const chargeById = charges(
      [withdrawal('w1')],
      [withdrawal('w2')],
      [transaction('d1'), fee('f1')],
      [transaction('d2'), fee('f2')],
    );

    const { equalTransfers, skipped } = buildOwnTransferPlans(allPairs(chargeById));

    expect(equalTransfers).toEqual([]);
    expect(skipped).toHaveLength(2);
  });
});

describe('equal transfers with locked ledger records', () => {
  const frozen = (...ids: string[]) => new Set(ids.map(id => `charge-${id}`));
  // both fees came in on the second deposit, so one of them has to move to the first
  const spread = charges(
    [withdrawal('w1')],
    [withdrawal('w2')],
    [transaction('d1')],
    [transaction('d2'), fee('f1'), fee('f2')],
  );
  const even = charges(
    [withdrawal('w1')],
    [withdrawal('w2')],
    [transaction('d1'), fee('f1')],
    [transaction('d2'), fee('f2')],
  );

  it('pairs them when no charge has any', () => {
    for (const chargeById of [spread, even]) {
      expect(buildOwnTransferPlans(allPairs(chargeById), chargeById).equalTransfers).toHaveLength(1);
    }
  });

  it('keeps the charge that has them', () => {
    const { equalTransfers, skipped } = buildOwnTransferPlans(
      allPairs(even),
      even,
      frozen('w1', 'd2'),
    );

    expect(equalTransfers.flatMap(({ plans }) => plans)).toMatchObject([
      { baseChargeId: 'charge-w1', chargeIdsToMerge: ['charge-d1'] },
      { baseChargeId: 'charge-d2', chargeIdsToMerge: ['charge-w2'] },
    ]);
    expect(skipped).toEqual([]);
  });

  it.each([
    ['both charges of a pair have them', even, ['w1', 'd1'], 'between two charges with locked'],
    ['a fee would leave a charge that has them', spread, ['d2'], 'a bank fee would have to be moved'],
    ['a fee would reach a charge that has them', spread, ['d1'], 'a bank fee would have to be moved'],
    [
      'the merge would lose a description',
      describeCharges(even, 'charge-w1', 'charge-w2'),
      ['d1'],
      'the other one has a description or tags',
    ],
  ])('leaves the group to a person when %s, and says so', (_, chargeById, frozenIds, reason) => {
    const { plans, equalTransfers, skipped } = buildOwnTransferPlans(
      allPairs(chargeById),
      chargeById,
      frozen(...frozenIds),
    );

    expect(plans).toEqual([]);
    expect(equalTransfers).toEqual([]);
    expect(skipped).toEqual([expect.stringContaining(reason), expect.stringContaining(reason)]);
  });

  it('says nothing when every charge has them', () => {
    const { equalTransfers, skipped } = buildOwnTransferPlans(
      allPairs(even),
      even,
      frozen('w1', 'w2', 'd1', 'd2'),
    );

    expect(equalTransfers).toEqual([]);
    expect(skipped).toEqual([]);
  });
});
