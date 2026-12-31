import { describe, expect, it } from 'vitest';
import type { IGetFinancialEntitiesByIdsResult } from '../../../financial-entities/types.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../ledger/types.js';
import {
  decorateLedgerRecords,
  getProfitLossReportAmounts,
  profitLossByYears,
} from '../profit-and-loss.helper.js';

let nextId = 0;

function record(
  invoiceDate: string,
  debit: string,
  credit: string,
  amount: number,
): IGetLedgerRecordsByDatesResult {
  nextId += 1;
  return {
    id: `record-${nextId}`,
    invoice_date: invoiceDate,
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  } as unknown as IGetLedgerRecordsByDatesResult;
}

const ENTITIES = new Map(
  (
    [
      { id: 'bank', sort_code: 100 },
      { id: 'revenue', sort_code: 800 },
      { id: 'cogs', sort_code: 910 },
      { id: 'rnd', sort_code: 920 },
      { id: 'subcontractor', sort_code: 924 },
      { id: 'admin', sort_code: 940 },
    ] as unknown as IGetFinancialEntitiesByIdsResult[]
  ).map(entity => [entity.id, entity]),
);

const LEDGER = [
  record('2021-06-01', 'bank', 'revenue', 100),
  record('2022-01-10', 'bank', 'revenue', 1000),
  record('2022-02-10', 'rnd', 'bank', 300),
  record('2022-03-10', 'subcontractor', 'bank', 50),
  record('2023-01-10', 'bank', 'revenue', 2000),
  record('2023-02-10', 'cogs', 'bank', 400),
  record('2023-12-31', 'admin', 'bank', 70),
  record('2025-05-05', 'bank', 'revenue', 9000),
];

describe('profitLossByYears', () => {
  it('gives each requested year its lines, in the order the years were asked', () => {
    const result = profitLossByYears(LEDGER, ENTITIES, [2023, 2022]);
    expect([...result.keys()]).toEqual([2023, 2022]);
    const y2022 = result.get(2022)!.amounts;
    expect(y2022.revenue.amount).toBe(1000);
    expect(y2022.researchAndDevelopmentExpenses.amount).toBe(-350);
    expect(y2022.profitBeforeTax.amount).toBe(650);
    const y2023 = result.get(2023)!.amounts;
    expect(y2023.revenue.amount).toBe(2000);
    expect(y2023.costOfSales.amount).toBe(-400);
    expect(y2023.managementAndGeneralExpenses.amount).toBe(-70);
    expect(y2023.grossProfitAmount).toBe(1600);
    expect(y2023.operatingProfitAmount).toBe(1530);
  });

  it('ignores the records of years that were not asked for', () => {
    const result = profitLossByYears(LEDGER, ENTITIES, [2022]);
    expect([...result.keys()]).toEqual([2022]);
    expect(result.get(2022)!.decoratedLedgerRecords).toHaveLength(3);
  });

  it('gives a year with no records zero amounts and no records', () => {
    const result = profitLossByYears(LEDGER, ENTITIES, [2024]);
    const year = result.get(2024)!;
    expect(year.decoratedLedgerRecords).toEqual([]);
    expect(year.amounts.revenue.amount).toBe(0);
    expect(year.amounts.profitBeforeTax.amount).toBe(0);
    expect(year.amounts.revenue.records).toEqual([]);
  });

  it('puts a record on the last day of a year in that year', () => {
    const result = profitLossByYears(LEDGER, ENTITIES, [2023, 2024]);
    expect(result.get(2023)!.amounts.managementAndGeneralExpenses.amount).toBe(-70);
    expect(result.get(2024)!.amounts.managementAndGeneralExpenses.amount).toBe(0);
  });

  it('computes a repeated year once, at its first place', () => {
    const result = profitLossByYears(LEDGER, ENTITIES, [2022, 2023, 2022]);
    expect([...result.keys()]).toEqual([2022, 2023]);
    expect(result.get(2022)!.decoratedLedgerRecords).toHaveLength(3);
  });

  it('decorates the records with the sort codes of their entities', () => {
    const [first] = profitLossByYears(LEDGER, ENTITIES, [2022]).get(2022)!.decoratedLedgerRecords;
    expect(first.credit_entity_sort_code1).toBe(800);
    expect(first.debit_entity_sort_code1).toBe(100);
  });

  it('is the per-year composition the reports used to do by hand, year by year', () => {
    const years = [2021, 2022, 2023, 2024, 2025];
    const result = profitLossByYears(LEDGER, ENTITIES, years);
    for (const year of years) {
      const byHand = getProfitLossReportAmounts(
        decorateLedgerRecords(
          LEDGER.filter(found => found.invoice_date.startsWith(String(year))),
          ENTITIES,
        ),
      );
      expect(result.get(year)!.amounts).toEqual(byHand);
    }
  });

  it('does not depend on the other years asked for', () => {
    const alone = profitLossByYears(LEDGER, ENTITIES, [2022]).get(2022);
    const together = profitLossByYears(LEDGER, ENTITIES, [2021, 2022, 2023]).get(2022);
    expect(together).toEqual(alone);
  });

  it('does not change the ledger records it is given', () => {
    const copy = structuredClone(LEDGER);
    profitLossByYears(LEDGER, ENTITIES, [2022, 2023]);
    expect(LEDGER).toEqual(copy);
  });
});
