import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  buildDepositTimeline,
  CAPITALIZED_INTEREST_ACTION,
  matchDepositTaxEvents,
  PAID_OUT_INTEREST_ACTION,
  REDEMPTION_INTEREST_ACTION,
  type DepositMovement,
  type DepositTaxEventRow,
} from '../deposit-timeline.helper.js';

const d = (date: string) => date as TimelessDateString;

function movement(
  chargeId: string,
  date: string,
  amount: number,
  { isPrincipal = true, rate = 1, id }: { isPrincipal?: boolean; rate?: number; id?: string } = {},
): DepositMovement {
  return { id: id ?? `${chargeId}-${amount}`, chargeId, date: d(date), amount, rate, isPrincipal };
}

function taxRow(
  date: string,
  action: string,
  amount: number,
  { charged = 0, credited = 0 }: { charged?: number; credited?: number } = {},
): DepositTaxEventRow {
  return {
    id: `${date}-${action}-${amount}`,
    date: d(date),
    actionTypeDescription: action,
    taxEventAmount: amount,
    debitAmount: charged,
    crditAmount: credited,
  };
}

// ILS prime deposit (made-up figures): a top-up and two partial withdrawals, then close. The bank
// realized interest on the whole deposit at every event; 16 of it was capitalized silently (no
// transaction), which is exactly what the final withdrawal over-draws by.
const ilsMovements: DepositMovement[] = [
  movement('c1', '2025-03-03', -6000),
  movement('c2', '2025-03-10', 20),
  movement('c2', '2025-03-10', 0.02, { isPrincipal: false }),
  movement('c3', '2025-03-20', -8000),
  movement('c4', '2025-03-24', 25),
  movement('c5', '2025-03-27', 13_971),
  movement('c5', '2025-03-27', 3, { isPrincipal: false }),
];

const ilsTaxRows: DepositTaxEventRow[] = [
  taxRow('2025-03-10', PAID_OUT_INTEREST_ACTION, 0.02),
  taxRow('2025-03-10', CAPITALIZED_INTEREST_ACTION, 5),
  taxRow('2025-03-20', CAPITALIZED_INTEREST_ACTION, 8),
  taxRow('2025-03-24', CAPITALIZED_INTEREST_ACTION, 3),
  taxRow('2025-03-27', PAID_OUT_INTEREST_ACTION, 3),
];

/** The bank rows with the closing row's description replaced */
const withClosingAction = (action: string) =>
  ilsTaxRows.map(row =>
    row.date === '2025-03-27' ? { ...row, actionTypeDescription: action } : row,
  );

function closedTimeline(rows: DepositTaxEventRow[]) {
  const { byDeposit, unmatched } = matchDepositTaxEvents(rows, [
    { depositId: 'dep', movements: ilsMovements },
  ]);
  expect(unmatched).toEqual([]);
  return buildDepositTimeline({
    currency: 'ILS',
    localCurrency: 'ILS',
    movements: ilsMovements,
    bankFigures: byDeposit.get('dep'),
    isClosed: true,
  });
}

function capitalizedByCharge(timeline: ReturnType<typeof buildDepositTimeline>) {
  return Object.fromEntries(
    timeline.steps.map(step => [step.chargeId, Math.round(step.capitalizedInterest * 100) / 100]),
  );
}

describe('buildDepositTimeline', () => {
  it('books the bank-reported capitalized interest and closes the deposit at zero', () => {
    const { byDeposit, unmatched } = matchDepositTaxEvents(ilsTaxRows, [
      { depositId: 'dep', movements: ilsMovements },
    ]);
    expect(unmatched).toEqual([]);

    const timeline = buildDepositTimeline({
      currency: 'ILS',
      localCurrency: 'ILS',
      movements: ilsMovements,
      bankFigures: byDeposit.get('dep'),
      isClosed: true,
    });

    expect(capitalizedByCharge(timeline)).toEqual({ c1: 0, c2: 5, c3: 8, c4: 3, c5: 0 });
    expect(timeline.steps.every(s => s.warnings.length === 0)).toBe(true);
    expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
    expect(timeline.finalLocal).toBeCloseTo(0, 6);
    expect(timeline.totalInterest).toBeCloseTo(19.02, 6);
    expect(timeline.steps[1].source).toBe('BANK');
    expect(timeline.warnings).toEqual([]);
  });

  it('infers the residual by accrual weight when the bank figures are missing', () => {
    const timeline = buildDepositTimeline({
      currency: 'ILS',
      localCurrency: 'ILS',
      movements: ilsMovements,
      isClosed: true,
    });

    expect(capitalizedByCharge(timeline)).toEqual({ c1: 0, c2: 4.26, c3: 6.07, c4: 5.67, c5: 0 });
    expect(timeline.steps[1].source).toBe('INFERRED');
    expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
    expect(timeline.warnings).toHaveLength(1);
  });

  it.each([REDEMPTION_INTEREST_ACTION, ` ${PAID_OUT_INTEREST_ACTION} `])(
    'takes a closing row described as "%s" as interest paid out',
    action => {
      const timeline = closedTimeline(withClosingAction(action));
      expect(capitalizedByCharge(timeline)).toEqual({ c1: 0, c2: 5, c3: 8, c4: 3, c5: 0 });
      expect(timeline.steps.at(-1)?.source).toBe('BANK');
      expect(timeline.steps.every(s => s.warnings.length === 0)).toBe(true);
      expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
      expect(timeline.warnings).toEqual([]);
    },
  );

  it('takes an unknown description on the closing event as paid out, with a warning', () => {
    const timeline = closedTimeline(withClosingAction('תיאור לא מוכר'));
    expect(capitalizedByCharge(timeline).c5).toBe(0);
    expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
    const closing = timeline.steps.at(-1)!;
    expect(closing.warnings).toHaveLength(1);
    expect(closing.warnings[0]).toContain('paid out');
  });

  it('takes an unknown description on a middle event as capitalized, with a warning', () => {
    const rows = ilsTaxRows.map(row =>
      row.date === '2025-03-20' ? { ...row, actionTypeDescription: 'תיאור לא מוכר' } : row,
    );
    const timeline = closedTimeline(rows);
    expect(capitalizedByCharge(timeline).c3).toBe(8);
    expect(timeline.steps[2].warnings).toHaveLength(1);
    expect(timeline.steps[2].warnings[0]).toContain('capitalized');
    expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
  });

  it('never overrides a bank figure with an inferred one', () => {
    // the bank reports the closing interest as capitalized, and every other event has bank
    // figures: there is nowhere to put the residual, so it is reported instead of inferred
    const timeline = closedTimeline(withClosingAction(CAPITALIZED_INTEREST_ACTION));
    expect(timeline.steps.every(s => s.source !== 'INFERRED')).toBe(true);
    expect(capitalizedByCharge(timeline).c5).toBe(3);
    expect(timeline.steps.at(-1)?.source).toBe('BANK');
    expect(timeline.finalPrincipal).toBeCloseTo(3, 6);
    expect(timeline.warnings).toHaveLength(1);
    expect(timeline.warnings[0]).toContain('unexplained principal');
    // the ledger reads step warnings only: the closing charge carries it too
    expect(timeline.steps.at(-1)?.warnings).toContain(timeline.warnings[0]);
  });

  it('infers nothing for an open deposit that is not over-withdrawn', () => {
    const timeline = buildDepositTimeline({
      currency: 'ILS',
      localCurrency: 'ILS',
      movements: ilsMovements.filter(m => m.chargeId !== 'c5'),
      isClosed: false,
    });
    expect(timeline.steps.every(s => s.capitalizedInterest === 0)).toBe(true);
    expect(timeline.finalPrincipal).toBeCloseTo(13_955, 6);
  });

  it('skips locked events when inferring', () => {
    const timeline = buildDepositTimeline({
      currency: 'ILS',
      localCurrency: 'ILS',
      movements: ilsMovements,
      isClosed: true,
      ledgerLock: d('2025-03-15'),
    });
    const capitalized = capitalizedByCharge(timeline);
    expect(capitalized.c2).toBe(0);
    expect(capitalized.c3 + capitalized.c4).toBeCloseTo(16, 6);
  });

  it('books tax withheld inside the deposit and on the paid-out interest', () => {
    const rows = [
      taxRow('2025-03-10', CAPITALIZED_INTEREST_ACTION, 5.9, { charged: 1.47 }),
      taxRow('2025-03-10', PAID_OUT_INTEREST_ACTION, 0.02, { charged: 0.01 }),
    ];
    const movements = [
      movement('c1', '2025-03-03', -6000),
      movement('c2', '2025-03-10', 20),
      movement('c2', '2025-03-10', 0.01, { isPrincipal: false }),
    ];
    const { byDeposit } = matchDepositTaxEvents(rows, [{ depositId: 'dep', movements }]);
    const timeline = buildDepositTimeline({
      currency: 'ILS',
      localCurrency: 'ILS',
      movements,
      bankFigures: byDeposit.get('dep'),
      isClosed: false,
    });
    const step = timeline.steps[1];
    expect(step.capitalizedInterest).toBeCloseTo(5.9, 6);
    expect(step.taxCapitalized).toBeCloseTo(1.47, 6);
    expect(step.taxPaidOut).toBeCloseTo(0.01, 6);
    expect(step.warnings).toEqual([]);
    expect(step.pAfter).toBeCloseTo(6000 + 5.9 - 1.47 - 20, 6);
  });

  it('warns when the paid-out interest does not match the charge interest lines', () => {
    const movements = [
      movement('c1', '2025-03-03', -1000),
      movement('c2', '2025-03-10', 100),
      movement('c2', '2025-03-10', 0.5, { isPrincipal: false }),
    ];
    const { byDeposit } = matchDepositTaxEvents(
      [taxRow('2025-03-10', PAID_OUT_INTEREST_ACTION, 0.9)],
      [{ depositId: 'dep', movements }],
    );
    const timeline = buildDepositTimeline({
      currency: 'ILS',
      localCurrency: 'ILS',
      movements,
      bankFigures: byDeposit.get('dep'),
      isClosed: false,
    });
    expect(timeline.steps[1].warnings).toHaveLength(1);
  });

  it.each([
    ['the first', 'c2'],
    ['a later', 'c3'],
  ])(
    'checks the paid-out interest against the whole day when it sits in %s charge of that day',
    (_, chargeWithInterest) => {
      const movements = [
        movement('c1', '2025-03-03', -1000),
        movement('c2', '2025-03-10', 400),
        movement('c3', '2025-03-10', 602),
        movement(chargeWithInterest, '2025-03-10', 0.5, { isPrincipal: false }),
      ];
      const { byDeposit } = matchDepositTaxEvents(
        [
          taxRow('2025-03-10', CAPITALIZED_INTEREST_ACTION, 2),
          taxRow('2025-03-10', PAID_OUT_INTEREST_ACTION, 0.5),
        ],
        [{ depositId: 'dep', movements }],
      );
      const timeline = buildDepositTimeline({
        currency: 'ILS',
        localCurrency: 'ILS',
        movements,
        bankFigures: byDeposit.get('dep'),
        isClosed: true,
      });
      expect(timeline.steps.flatMap(step => step.warnings)).toEqual([]);
      expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
    },
  );

  describe('a charge with several movements', () => {
    // the same deposit, with the two withdrawals and the close all in one charge
    const merged = ilsMovements.map(m =>
      ['c2', 'c4', 'c5'].includes(m.chargeId) ? { ...m, chargeId: 'merged' } : m,
    );
    const build = (withBankRows: boolean) =>
      buildDepositTimeline({
        currency: 'ILS',
        localCurrency: 'ILS',
        movements: merged,
        bankFigures: withBankRows
          ? matchDepositTaxEvents(ilsTaxRows, [{ depositId: 'dep', movements: merged }]).byDeposit.get(
              'dep',
            )
          : undefined,
        isClosed: true,
      });

    it.each([true, false])(
      'replays the same events as one charge per movement (bank rows: %s)',
      withBankRows => {
        const separate = withBankRows
          ? closedTimeline(ilsTaxRows)
          : buildDepositTimeline({
              currency: 'ILS',
              localCurrency: 'ILS',
              movements: ilsMovements,
              isClosed: true,
            });
        const timeline = build(withBankRows);
        const ignoringCharge = (steps: typeof timeline.steps) =>
          steps.map(({ chargeId: _chargeId, ...step }) => step);
        expect(ignoringCharge(timeline.steps)).toEqual(ignoringCharge(separate.steps));
        expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
        expect(timeline.totalInterest).toBeCloseTo(separate.totalInterest, 6);
      },
    );

    it('keeps the movements of one date in one event', () => {
      const timeline = buildDepositTimeline({
        currency: 'ILS',
        localCurrency: 'ILS',
        movements: [
          movement('c1', '2025-03-03', -1000, { id: 'a' }),
          movement('c2', '2025-03-10', 200, { id: 'b' }),
          movement('c2', '2025-03-10', 300, { id: 'c' }),
        ],
        isClosed: false,
      });
      expect(timeline.steps.map(s => [s.transactionIds, s.principalFlow])).toEqual([
        [['a'], 1000],
        [['b', 'c'], -500],
      ]);
    });

    it('puts an interest line of another date with the closest movement', () => {
      const timeline = buildDepositTimeline({
        currency: 'ILS',
        localCurrency: 'ILS',
        movements: [
          movement('c1', '2025-03-03', -1000, { id: 'a' }),
          movement('c2', '2025-03-10', 200, { id: 'b' }),
          movement('c2', '2025-03-20', 300, { id: 'c' }),
          movement('c2', '2025-03-19', 1, { id: 'i', isPrincipal: false }),
        ],
        isClosed: false,
      });
      expect(timeline.steps.map(s => [s.transactionIds, s.visibleInterest])).toEqual([
        [['a'], 0],
        [['b'], 0],
        [['c', 'i'], 1],
      ]);
    });
  });

  describe('foreign currency', () => {
    // deposit 1000 at 3.5, withdraw 300 at 3.7, top up 500 at 3.6, close (1200) at 3.8
    const usd = [
      movement('u1', '2025-01-10', -1000, { rate: 3.5 }),
      movement('u2', '2025-03-10', 300, { rate: 3.7 }),
      movement('u3', '2025-06-10', -500, { rate: 3.6 }),
      movement('u4', '2025-09-10', 1200, { rate: 3.8 }),
    ];

    it('revalues the carried principal at every event without double-counting', () => {
      const timeline = buildDepositTimeline({
        currency: 'USD',
        localCurrency: 'ILS',
        movements: usd,
        isClosed: true,
      });
      const revaluations = timeline.steps.map(s => Math.round(s.revaluation * 100) / 100);
      expect(revaluations).toEqual([0, 200, -70, 240]);
      // total FX gain = local out − local in
      const localIn = 1000 * 3.5 + 500 * 3.6;
      const localOut = 300 * 3.7 + 1200 * 3.8;
      expect(revaluations.reduce((a, b) => a + b, 0)).toBeCloseTo(localOut - localIn, 6);
      expect(timeline.finalLocal).toBeCloseTo(0, 6);
    });

    it('resets the basis at a booked year-end checkpoint', () => {
      const movements = [
        movement('u1', '2024-11-10', -1000, { rate: 3.5 }),
        movement('u2', '2025-02-10', 1000, { rate: 3.8 }),
      ];
      const timeline = buildDepositTimeline({
        currency: 'USD',
        localCurrency: 'ILS',
        movements,
        yearEnds: [{ date: d('2024-12-31'), rate: 3.6 }],
        isClosed: true,
      });
      expect(timeline.yearEnds).toHaveLength(1);
      expect(timeline.yearEnds[0].revaluation).toBeCloseTo(100, 6);
      expect(timeline.steps[1].revaluation).toBeCloseTo(200, 6);
    });

    it('reports a year-end checkpoint for a deposit still open', () => {
      const timeline = buildDepositTimeline({
        currency: 'USD',
        localCurrency: 'ILS',
        movements: [movement('u1', '2025-11-10', -1000, { rate: 3.5 })],
        yearEnds: [{ date: d('2025-12-31'), rate: 3.4 }],
        isClosed: false,
      });
      expect(timeline.yearEnds[0].revaluation).toBeCloseTo(-100, 6);
    });

    it('infers capitalized interest in the deposit currency', () => {
      const movements = [
        movement('u1', '2025-01-10', -1000, { rate: 3.5 }),
        movement('u2', '2025-03-10', 300, { rate: 3.7 }),
        movement('u3', '2025-06-10', 710, { rate: 3.8 }),
      ];
      const timeline = buildDepositTimeline({
        currency: 'USD',
        localCurrency: 'ILS',
        movements,
        isClosed: true,
      });
      expect(timeline.steps[1].capitalizedInterest).toBeCloseTo(10, 6);
      expect(timeline.steps[1].capitalizedInterestLocal).toBeCloseTo(37, 6);
      expect(timeline.finalPrincipal).toBeCloseTo(0, 6);
      expect(timeline.finalLocal).toBeCloseTo(0, 6);
    });
  });
});

describe('matchDepositTaxEvents', () => {
  it('leaves rows with no deposit event that day unmatched', () => {
    const { unmatched } = matchDepositTaxEvents(
      [taxRow('2025-02-03', CAPITALIZED_INTEREST_ACTION, 10.57)],
      [{ depositId: 'dep', movements: ilsMovements }],
    );
    expect(unmatched).toHaveLength(1);
  });

  it('splits a capitalized row between deposits with an event on the same day', () => {
    const a = [movement('a1', '2025-01-01', -3000), movement('a2', '2025-02-01', 100)];
    const b = [movement('b1', '2025-01-01', -1000), movement('b2', '2025-02-01', 50)];
    const { byDeposit } = matchDepositTaxEvents(
      [taxRow('2025-02-01', CAPITALIZED_INTEREST_ACTION, 8)],
      [
        { depositId: 'a', movements: a },
        { depositId: 'b', movements: b },
      ],
    );
    const figuresA = byDeposit.get('a')?.get(d('2025-02-01'));
    const figuresB = byDeposit.get('b')?.get(d('2025-02-01'));
    expect(figuresA?.capitalizedInterest).toBeCloseTo(6, 6);
    expect(figuresB?.capitalizedInterest).toBeCloseTo(2, 6);
    expect(figuresA?.allocated).toBe(true);
  });

  describe('a capitalized row with a paid-out row of its product that day', () => {
    // a is withdrawn from (with an interest line); b, a much larger deposit, is topped up
    const a = [
      movement('a1', '2025-01-01', -1000),
      movement('a2', '2025-02-01', 100),
      movement('a2', '2025-02-01', 0.3, { isPrincipal: false }),
    ];
    const b = [movement('b1', '2025-01-01', -90_000), movement('b2', '2025-02-01', -5000)];
    const rows = (paidOutProduct: string) => [
      { ...taxRow('2025-02-01', CAPITALIZED_INTEREST_ACTION, 2), productName: 'P1' },
      { ...taxRow('2025-02-01', PAID_OUT_INTEREST_ACTION, 0.3), productName: paidOutProduct },
    ];
    const match = (paidOutProduct: string) =>
      matchDepositTaxEvents(rows(paidOutProduct), [
        { depositId: 'a', movements: a },
        { depositId: 'b', movements: b },
      ]).byDeposit;

    it('goes with it to the same deposit', () => {
      const figuresA = match('P1').get('a')?.get(d('2025-02-01'));
      expect(figuresA?.capitalizedInterest).toBeCloseTo(2, 6);
      expect(figuresA?.paidOutInterest).toBeCloseTo(0.3, 6);
      expect(figuresA?.allocated).toBe(false);
    });

    it('is still split when the paid-out row is of another product', () => {
      const byDeposit = match('P2');
      expect(byDeposit.get('a')?.get(d('2025-02-01'))?.capitalizedInterest).toBeCloseTo(0.02, 6);
      expect(byDeposit.get('b')?.get(d('2025-02-01'))?.capitalizedInterest).toBeCloseTo(1.98, 6);
    });
  });

  it('puts an unknown row read as paid out on the closing deposit only', () => {
    // b's interest line fits the row better, but only a is closing that day
    const a = [
      movement('a1', '2025-01-01', -3000),
      movement('a2', '2025-02-01', 3001),
      movement('a2', '2025-02-01', 0.4, { isPrincipal: false }),
    ];
    const b = [
      movement('b1', '2025-01-01', -1000),
      movement('b2', '2025-02-01', 50),
      movement('b2', '2025-02-01', 0.07, { isPrincipal: false }),
    ];
    const { byDeposit } = matchDepositTaxEvents(
      [taxRow('2025-02-01', 'תיאור לא מוכר', 0.07)],
      [
        { depositId: 'a', movements: a },
        { depositId: 'b', movements: b },
      ],
    );
    const figuresA = byDeposit.get('a')?.get(d('2025-02-01'));
    expect(figuresA?.paidOutInterest).toBeCloseTo(0.07, 6);
    expect(figuresA?.warnings).toHaveLength(1);
    expect(byDeposit.get('b')).toBeUndefined();
  });

  it('does not take a partial withdrawal matched through a later alt date as closing', () => {
    const movements = [
      movement('c1', '2025-01-01', -1000),
      { ...movement('c2', '2025-02-01', 900), altDate: d('2025-02-03') },
    ];
    const { byDeposit } = matchDepositTaxEvents(
      [taxRow('2025-02-03', 'תיאור לא מוכר', 2)],
      [{ depositId: 'dep', movements }],
    );
    const figures = byDeposit.get('dep')?.get(d('2025-02-01'));
    expect(figures?.capitalizedInterest).toBeCloseTo(2, 6);
    expect(figures?.paidOutInterest).toBe(0);
    expect(figures?.warnings[0]).toContain('capitalized');
  });

  it('assigns a paid-out row to the deposit whose interest line fits it', () => {
    const a = [
      movement('a1', '2025-01-01', -3000),
      movement('a2', '2025-02-01', 100),
      movement('a2', '2025-02-01', 0.4, { isPrincipal: false }),
    ];
    const b = [
      movement('b1', '2025-01-01', -1000),
      movement('b2', '2025-02-01', 50),
      movement('b2', '2025-02-01', 0.07, { isPrincipal: false }),
    ];
    const { byDeposit } = matchDepositTaxEvents(
      [taxRow('2025-02-01', PAID_OUT_INTEREST_ACTION, 0.07)],
      [
        { depositId: 'a', movements: a },
        { depositId: 'b', movements: b },
      ],
    );
    expect(byDeposit.get('b')?.get(d('2025-02-01'))?.paidOutInterest).toBeCloseTo(0.07, 6);
    expect(byDeposit.get('a')).toBeUndefined();
  });
});
