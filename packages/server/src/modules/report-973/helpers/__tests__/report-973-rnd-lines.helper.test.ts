import { describe, expect, it } from 'vitest';
import {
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
