import { describe, expect, it } from 'vitest';
import { buildPartD } from '../../domain/index.js';
import { counterparty, partDInput } from '../../domain/__tests__/fixtures.js';
import {
  chargesWithPassThroughRndLines,
  crossYearAccountIds,
  extractRndLines,
  type RndEntity,
  type RndLedgerRecord,
} from '../report-973-rnd-lines.helper.js';

const entities = new Map<string, RndEntity>([
  ['dev', { name: 'Development', sort_code: 920 }],
  ['sub', { name: 'Subcontractors', sort_code: 924 }],
  ['vat', { name: 'Input VAT', sort_code: 1420 }],
  ['acme', { name: 'Acme Labs Ltd', sort_code: 1100 }],
  ['bank', { name: 'Bank', sort_code: 800 }],
]);

const record = (over: Partial<RndLedgerRecord>): RndLedgerRecord => ({
  charge_id: 'charge-1',
  invoice_date: '2023-03-15',
  credit_entity1: null,
  credit_entity2: null,
  credit_local_amount1: null,
  credit_local_amount2: null,
  debit_entity1: null,
  debit_entity2: null,
  debit_local_amount1: null,
  debit_local_amount2: null,
  ...over,
});

describe('extractRndLines', () => {
  it('turns an R&D debit into a positive line whose counterparty is the credited business', () => {
    expect(
      extractRndLines(
        [
          record({
            debit_entity1: 'dev',
            debit_local_amount1: '1000',
            debit_entity2: 'vat',
            debit_local_amount2: '170',
            credit_entity1: 'acme',
            credit_local_amount1: '1170',
          }),
        ],
        entities,
      ),
    ).toEqual([
      {
        chargeId: 'charge-1',
        taxCategoryId: 'dev',
        taxCategoryName: 'Development',
        sortCode: 920,
        counterpartyId: 'acme',
        date: '2023-03-15',
        amount: 1000,
      },
    ]);
  });

  it('turns an R&D credit into a negative line and ignores records without R&D', () => {
    const lines = extractRndLines(
      [
        record({
          credit_entity1: 'sub',
          credit_local_amount1: '300',
          debit_entity1: 'acme',
          debit_local_amount1: '300',
        }),
        record({
          charge_id: 'charge-2',
          debit_entity1: 'bank',
          debit_local_amount1: '50',
          credit_entity1: 'acme',
          credit_local_amount1: '50',
        }),
      ],
      entities,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ taxCategoryId: 'sub', amount: -300, counterpartyId: 'acme' });
  });

  it('has no counterparty when the other side holds only R&D categories', () => {
    const lines = extractRndLines(
      [
        record({
          debit_entity1: 'dev',
          debit_local_amount1: '80',
          credit_entity1: 'sub',
          credit_local_amount1: '80',
        }),
      ],
      entities,
    );
    expect(lines.map(line => [line.taxCategoryId, line.amount, line.counterpartyId])).toEqual([
      ['dev', 80, null],
      ['sub', -80, null],
    ]);
  });

  it('picks the largest non-R&D entity on the other side', () => {
    const [line] = extractRndLines(
      [
        record({
          debit_entity1: 'dev',
          debit_local_amount1: '500',
          credit_entity1: 'bank',
          credit_local_amount1: '100',
          credit_entity2: 'acme',
          credit_local_amount2: '400',
        }),
      ],
      entities,
    );
    expect(line?.counterpartyId).toBe('acme');
  });
});

describe('extractRndLines with a year-end accrual', () => {
  // an "expenses to pay" accrual: R&D debited against the cross-year account, not the supplier
  const accrualEntities = new Map<string, RndEntity>([
    ...entities,
    ['expenses-to-pay', { name: 'Expenses to pay', sort_code: 1900 }],
    ['supplier-abroad', { name: 'Supplier Abroad Inc', sort_code: 1100 }],
    ['worker-a', { name: 'Worker A', sort_code: 1100 }],
    ['worker-b', { name: 'Worker B', sort_code: 1100 }],
  ]);
  const accrual = (over: Partial<RndLedgerRecord> = {}) =>
    record({
      charge_id: 'charge-accrual',
      invoice_date: '2023-12-31',
      debit_entity1: 'dev',
      debit_local_amount1: '2000',
      credit_entity1: 'expenses-to-pay',
      credit_local_amount1: '2000',
      ...over,
    });
  const accountIds = new Set(['expenses-to-pay']);
  const passThrough = (
    shares: { counterpartyId: string; reference: string | null; weight: number; feeOnly?: boolean }[],
  ) => ({
    accountIds,
    chargeCounterparties: new Map([['charge-accrual', shares]]),
  });

  it('takes the counterparty from the charge, not from the accrual account', () => {
    expect(
      extractRndLines(
        [accrual()],
        accrualEntities,
        passThrough([{ counterpartyId: 'supplier-abroad', reference: null, weight: 1 }]),
      ),
    ).toEqual([expect.objectContaining({ counterpartyId: 'supplier-abroad', amount: 2000 })]);
  });

  it("takes the worker of the line's document", () => {
    const shares = [
      { counterpartyId: 'worker-a', reference: 'INV-1', weight: 1500 },
      { counterpartyId: 'worker-b', reference: 'INV-2', weight: 500 },
    ];
    expect(
      extractRndLines([accrual({ reference1: 'INV-2' })], accrualEntities, passThrough(shares)),
    ).toEqual([expect.objectContaining({ counterpartyId: 'worker-b', amount: 2000 })]);
  });

  it('splits a line of a batch charge between its workers by their documents', () => {
    const shares = [
      { counterpartyId: 'worker-a', reference: 'INV-1', weight: 1500 },
      { counterpartyId: 'worker-b', reference: 'INV-2', weight: 500 },
    ];
    const lines = extractRndLines([accrual()], accrualEntities, passThrough(shares));
    expect(lines.map(line => [line.counterpartyId, line.amount])).toEqual([
      ['worker-a', 1500],
      ['worker-b', 500],
    ]);
  });

  it("leaves the platform's fee document out of a line that names no document", () => {
    const shares = [
      { counterpartyId: 'worker-a', reference: 'INV-1', weight: 1900 },
      { counterpartyId: 'platform', reference: 'FEE-1', weight: 100, feeOnly: true },
    ];
    expect(
      extractRndLines([accrual()], accrualEntities, passThrough(shares)).map(line => [
        line.counterpartyId,
        line.amount,
      ]),
    ).toEqual([['worker-a', 2000]]);
    // a line of the fee document itself stays on it
    expect(
      extractRndLines([accrual({ reference1: 'FEE-1' })], accrualEntities, passThrough(shares))[0]
        .counterpartyId,
    ).toBe('platform');
  });

  it('keeps the account when the charge has no counterparty, and without the accounts', () => {
    expect(extractRndLines([accrual()], accrualEntities, passThrough([]))[0].counterpartyId).toBe(
      'expenses-to-pay',
    );
    expect(extractRndLines([accrual()], accrualEntities)[0].counterpartyId).toBe(
      'expenses-to-pay',
    );
  });

  it('lists the charges that need their counterparties', () => {
    expect(
      chargesWithPassThroughRndLines(
        [accrual(), record({ debit_entity1: 'dev', debit_local_amount1: '1', credit_entity1: 'acme' })],
        accrualEntities,
        accountIds,
      ),
    ).toEqual(['charge-accrual']);
    expect(crossYearAccountIds({ a: 'expenses-to-pay', b: null })).toEqual(accountIds);
  });

  it('classifies the accrual in Part D by its counterparty', () => {
    const abroad = buildPartD(
      partDInput({
        lines: extractRndLines(
          [accrual()],
          accrualEntities,
          passThrough([{ counterpartyId: 'supplier-abroad', reference: null, weight: 1 }]),
        ),
        counterparties: [counterparty({ id: 'supplier-abroad', country: 'USA' })],
      }),
    );
    expect(abroad.cells.find(cell => cell.id === 'D.r23.abroadQualifying')?.value).toBe(2000);
    // the Israeli worker paid through a platform is attributed to Israel, not to the platform
    const worker = buildPartD(
      partDInput({
        lines: extractRndLines(
          [accrual()],
          accrualEntities,
          passThrough([{ counterpartyId: 'worker-a', reference: 'INV-1', weight: 2000 }]),
        ),
        counterparties: [counterparty({ id: 'worker-a', country: 'ISR' })],
      }),
    );
    expect(worker.classification[0]).toMatchObject({ location: 'ISRAEL' });
  });
});
