import { describe, expect, it } from 'vitest';
import type { IGetTransferFeeMergeCandidatesResult } from '../../types.js';
import { buildTransferFeeMergePlans } from '../merge-transfer-fee-charges.helper.js';

type Row = IGetTransferFeeMergeCandidatesResult;
type Kind = 'FEE' | 'TO_OTHER' | 'OTHER_BANK';

const DESCRIPTIONS: Record<Kind, string> = {
  FEE: 'עמ העברה/הפקדה TRANS/DEP FEE',
  TO_OTHER: "העברה לאחר ACME TR' TO OTH",
  OTHER_BANK: 'העברה מהבנק ACME TR OTH BNK',
};

let nextId = 0;

function row(
  kind: Kind,
  chargeId: string,
  date: string,
  amount: string,
  reference: string,
  overrides: Partial<Row> = {},
): Row {
  nextId += 1;
  return {
    id: `tx-${String(nextId).padStart(4, '0')}`,
    charge_id: chargeId,
    account_id: 'account-1',
    event_date: date,
    amount,
    currency: 'ILS',
    source_reference: reference,
    source_description: DESCRIPTIONS[kind],
    kind,
    charge_transaction_count: 1,
    reference_shared: false,
    ...overrides,
  } as Row;
}

/** A charge that already holds a transfer and its fee under one reference: what a kind costs. */
function matchedPair(
  kind: Exclude<Kind, 'FEE'>,
  chargeId: string,
  date: string,
  fee: string,
  reference: string,
): Row[] {
  const shared = { charge_transaction_count: 2, reference_shared: true };
  return [
    row(kind, chargeId, date, '-1000.00', reference, shared),
    row('FEE', chargeId, date, fee, reference, shared),
  ];
}

/** Earlier charges that say a transfer to another account costs 2.55 and one to another bank 10.25 */
function history(): Row[] {
  return [
    ...matchedPair('TO_OTHER', 'old-1', '2026-11-08', '-2.55', '491000001'),
    ...matchedPair('OTHER_BANK', 'old-2', '2026-11-09', '-10.25', '491000002'),
  ];
}

describe('buildTransferFeeMergePlans', () => {
  it('gives each fee to the transfer of the kind that costs its amount', () => {
    const plans = buildTransferFeeMergePlans([
      ...history(),
      row('OTHER_BANK', 'bank', '2026-12-15', '-9000.00', '499000071'),
      row('TO_OTHER', 'other-a', '2026-12-15', '-20000.00', '499000448'),
      row('TO_OTHER', 'other-b', '2026-12-15', '-14000.00', '499008018'),
      row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661'),
      row('FEE', 'fee-2', '2026-12-15', '-2.55', '34900663'),
      row('FEE', 'fee-3', '2026-12-15', '-10.25', '34900667'),
    ]);

    expect(plans).toEqual(
      expect.arrayContaining([
        { reference: '34900667', baseChargeId: 'bank', chargeIdsToMerge: ['fee-3'] },
        // equal fees: paired with the equal transfers in reference order
        { reference: '34900661', baseChargeId: 'other-a', chargeIdsToMerge: ['fee-1'] },
        { reference: '34900663', baseChargeId: 'other-b', chargeIdsToMerge: ['fee-2'] },
      ]),
    );
    expect(plans).toHaveLength(3);
  });

  it('leaves the fees of a price alone when there are not as many transfers of that price', () => {
    const plans = buildTransferFeeMergePlans([
      ...history(),
      row('TO_OTHER', 'other-a', '2026-12-15', '-20000.00', '499000448'),
      row('TO_OTHER', 'other-b', '2026-12-15', '-14000.00', '499008018'),
      row('OTHER_BANK', 'bank', '2026-12-15', '-9000.00', '499000071'),
      row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661'),
      row('FEE', 'fee-3', '2026-12-15', '-10.25', '34900667'),
    ]);

    expect(plans).toEqual([
      { reference: '34900667', baseChargeId: 'bank', chargeIdsToMerge: ['fee-3'] },
    ]);
  });

  it('only pairs a fee with a transfer of the same account and day', () => {
    expect(
      buildTransferFeeMergePlans([
        ...history(),
        row('TO_OTHER', 'next-day', '2026-12-16', '-500.00', '499000448'),
        row('TO_OTHER', 'other-account', '2026-12-15', '-500.00', '499000449', {
          account_id: 'account-2',
        }),
        row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661'),
      ]),
    ).toEqual([]);
  });

  it('skips a transfer whose charge already has a transfer fee', () => {
    expect(
      buildTransferFeeMergePlans([
        ...history(),
        ...matchedPair('TO_OTHER', 'settled', '2026-12-15', '-2.55', '499000448'),
        row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661'),
      ]),
    ).toEqual([]);
  });

  it('skips a fee that is not alone in its charge, or whose reference another transaction has', () => {
    expect(
      buildTransferFeeMergePlans([
        ...history(),
        row('TO_OTHER', 'other-a', '2026-12-15', '-500.00', '499000448'),
        row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661', { charge_transaction_count: 2 }),
      ]),
    ).toEqual([]);
    expect(
      buildTransferFeeMergePlans([
        ...history(),
        row('TO_OTHER', 'other-a', '2026-12-15', '-500.00', '499000448'),
        row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661', { reference_shared: true }),
      ]),
    ).toEqual([]);
  });

  it('leaves the day alone when one of its transfers is of a kind with no known price', () => {
    expect(
      buildTransferFeeMergePlans([
        ...matchedPair('TO_OTHER', 'old-1', '2026-11-08', '-2.55', '491000001'),
        row('TO_OTHER', 'other-a', '2026-12-15', '-500.00', '499000448'),
        row('OTHER_BANK', 'bank', '2026-12-15', '-800.00', '499000071'),
        row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661'),
      ]),
    ).toEqual([]);
  });

  it('follows a price change from the day a matched fee shows the new price', () => {
    const rows = [
      ...history(),
      ...matchedPair('TO_OTHER', 'old-3', '2026-12-01', '-3.00', '495000001'),
      row('TO_OTHER', 'before', '2026-11-20', '-500.00', '493000001'),
      row('FEE', 'fee-before', '2026-11-20', '-2.55', '33000001'),
      row('TO_OTHER', 'after', '2026-12-15', '-500.00', '499000448'),
      row('FEE', 'fee-after', '2026-12-15', '-3.00', '34900661'),
      row('TO_OTHER', 'stale', '2026-12-16', '-500.00', '499000500'),
      row('FEE', 'fee-stale', '2026-12-16', '-2.55', '34900700'),
    ];

    expect(buildTransferFeeMergePlans(rows)).toEqual([
      { reference: '33000001', baseChargeId: 'before', chargeIdsToMerge: ['fee-before'] },
      { reference: '34900661', baseChargeId: 'after', chargeIdsToMerge: ['fee-after'] },
    ]);
  });

  it('learns nothing from fees put by hand into a charge without their transfers', () => {
    // As on a payroll day: the day's transfer fees were put in the salary charge, whose voucher
    // payments (no fee of their own, so not among the rows) do not count as transfers
    const byHand = { charge_transaction_count: 6 };
    const salaryCharge = [
      row('FEE', 'salary', '2026-09-07', '-2.55', '25094992', byHand),
      row('FEE', 'salary', '2026-09-07', '-2.55', '25094994', byHand),
    ];

    expect(
      buildTransferFeeMergePlans([
        ...salaryCharge,
        row('TO_OTHER', 'other-a', '2026-12-10', '-500.00', '499000448'),
        row('FEE', 'fee-1', '2026-12-10', '-2.55', '34000001'),
      ]),
    ).toEqual([]);
  });

  it('trusts the charges where fee and transfer share a reference over one put together by hand', () => {
    // A fee put with the wrong kind of transfer by hand: ignored, references say otherwise
    const mismatched = [
      row('TO_OTHER', 'wrong', '2026-11-20', '-8000.00', '456159483', {
        charge_transaction_count: 2,
      }),
      row('FEE', 'wrong', '2026-11-20', '-10.25', '12074692', { charge_transaction_count: 2 }),
    ];

    expect(
      buildTransferFeeMergePlans([
        ...history(),
        ...mismatched,
        row('TO_OTHER', 'other-a', '2026-12-10', '-500.00', '499000448'),
        row('FEE', 'fee-1', '2026-12-10', '-2.55', '34000001'),
      ]),
    ).toEqual([{ reference: '34000001', baseChargeId: 'other-a', chargeIdsToMerge: ['fee-1'] }]);
  });

  it('uses a charge put together by hand when no reference vouches for the kind', () => {
    const byHand = { charge_transaction_count: 2 };

    expect(
      buildTransferFeeMergePlans([
        row('OTHER_BANK', 'manual', '2026-11-20', '-8000.00', '456159483', byHand),
        row('FEE', 'manual', '2026-11-20', '-10.25', '12074692', byHand),
        row('OTHER_BANK', 'bank', '2026-12-10', '-900.00', '499000071'),
        row('FEE', 'fee-1', '2026-12-10', '-10.25', '34000001'),
      ]),
    ).toEqual([{ reference: '34000001', baseChargeId: 'bank', chargeIdsToMerge: ['fee-1'] }]);
  });

  it('plans nothing when no charge has shown what a transfer costs', () => {
    expect(
      buildTransferFeeMergePlans([
        row('TO_OTHER', 'other-a', '2026-12-15', '-500.00', '499000448'),
        row('FEE', 'fee-1', '2026-12-15', '-2.55', '34900661'),
      ]),
    ).toEqual([]);
  });
});
