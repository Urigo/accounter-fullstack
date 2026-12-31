import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  freeName,
  isInBank,
  planCosts,
  planExpenseReport,
  planJournal,
} from '../import-plan.helper.js';
import type { NetSuiteExpenseLine, NetSuiteExpenseReport } from '../netsuite.helper.js';
import { EXCESS_LINE_MEMO, type NetSuitePostedLine } from '../posted-lines.helper.js';
import { postedLine } from './posted-line.fixture.js';

const day = (value: string) => value as TimelessDateString;

describe('planExpenseReport', () => {
  const report = (over: Partial<NetSuiteExpenseReport> = {}): NetSuiteExpenseReport => ({
    id: '9001',
    number: 'EXP9001',
    date: day('2026-06-30'),
    employeeId: '501',
    employeeName: 'Dana Example',
    subsidiaryId: '3',
    currency: 'ILS',
    total: 500,
    memo: 'June',
    status: 'Approved by Accounting',
    externalId: null,
    ...over,
  });
  const line = (number: number, over: Partial<NetSuiteExpenseLine> = {}): NetSuiteExpenseLine => ({
    id: `9001:${number}`,
    line: number,
    date: day('2026-06-10'),
    categoryId: '8',
    categoryName: 'Meals',
    amount: 118,
    currency: 'ILS',
    exchangeRate: 1,
    reportAmount: 118,
    memo: 'Lunch',
    taxAmount: 18,
    taxCodeId: '71',
    hasReceipt: true,
    isNonReimbursable: false,
    isCorporateCard: false,
    travelRecordId: null,
    nonDeductibleAccountId: null,
    ...over,
  });
  const plan = (lines: NetSuiteExpenseLine[], over: Partial<NetSuiteExpenseReport> = {}) =>
    planExpenseReport(report(over), lines, { localCurrency: Currency.Ils });

  it('takes what the employee paid, with the VAT of what was bought here', () => {
    const { documents, costs, skipped } = plan([
      line(1),
      // VAT of another country is not VAT to deduct
      line(2, { currency: 'EUR', amount: 50, taxAmount: 8, travelRecordId: '77', memo: null }),
    ]);
    expect({ costs, skipped }).toEqual({ costs: [], skipped: [] });
    expect(documents).toEqual([
      {
        recordType: 'EXPENSE_REPORT',
        netsuiteId: '9001',
        number: 'EXP9001',
        employeeId: '501',
        date: '2026-06-30',
        currency: 'ILS',
        memo: 'June',
        expenses: [
          expect.objectContaining({ id: '9001:1', amount: 118, vat: 18, travelRecordId: null }),
          expect.objectContaining({ id: '9001:2', amount: 50, vat: null, travelRecordId: '77' }),
        ],
      },
    ]);
  });

  it('knows the lines of a report that Accounter sends by their place', () => {
    const idsOf = (numbers: number[]) =>
      plan(
        numbers.map(number => line(number)),
        { externalId: 'accounter-expenses-example' },
      ).documents[0]!.expenses.map(({ id }) => id);
    expect(idsOf([1, 2])).toEqual(['9001:place-1', '9001:place-2']);
    // NetSuite gave them new numbers when it was sent again
    expect(idsOf([3, 4])).toEqual(idsOf([1, 2]));
  });

  it('takes what a company card paid as a cost of the trip, never as money owed', () => {
    const { documents, costs, skipped } = plan([
      line(1, { isCorporateCard: true, travelRecordId: '77' }),
      line(2, { isNonReimbursable: true }),
    ]);
    expect(documents).toEqual([]);
    expect(costs).toEqual([
      expect.objectContaining({ id: '9001:1', travelRecordId: '77', reference: 'EXP9001' }),
    ]);
    expect(skipped).toEqual([
      expect.objectContaining({ line: 2, reason: 'COMPANY_PAID_OUTSIDE_A_TRIP' }),
    ]);
  });

  it('says why it leaves a line out', () => {
    expect(
      plan([
        line(1, { date: null }),
        line(2, { currency: 'THB' }),
        line(3, { amount: 0 }),
      ]).skipped.map(({ reason, detail }) => [reason, detail]),
    ).toEqual([
      ['NO_DATE', null],
      ['UNSUPPORTED_CURRENCY', 'THB'],
      ['NO_AMOUNT', null],
    ]);
    expect(plan([line(1)], { status: 'Pending Accounting Approval' })).toEqual({
      documents: [],
      costs: [],
      skipped: [
        {
          id: '9001:1',
          documentNumber: 'EXP9001',
          line: 1,
          reason: 'NOT_APPROVED',
          detail: 'Pending Accounting Approval',
        },
      ],
    });
  });
});

describe('planJournal', () => {
  const journal = (lines: Array<Parameters<typeof postedLine>[0]>) =>
    planJournal(
      lines.map((line, index) =>
        postedLine({
          transactionId: '800',
          transactionNumber: 'JE800',
          transactionType: 'Journal',
          line: index,
          ...line,
        }),
      ),
      {
        payableAccountId: '210',
        localCurrency: Currency.Ils,
        travellers: new Map([['77', '501']]),
      },
    );
  const owes = (entityId: string, amount: number) => ({
    accountId: '210',
    accountType: 'AcctPay',
    foreignAmount: -amount,
    entityId,
  });

  it('takes the costs of an entry that owes one employee, VAT included', () => {
    const { documents, skipped } = journal([
      { foreignAmount: 100, taxAmount: 18, memo: 'Taxi' },
      { foreignAmount: 18, isTaxLine: true },
      { foreignAmount: 40, memo: null, transactionMemo: 'June expenses' },
      owes('501', 158),
    ]);
    expect(skipped).toEqual([]);
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      recordType: 'JOURNAL_ENTRY',
      netsuiteId: '800',
      employeeId: '501',
      expenses: [
        { id: '800:0', amount: 118, vat: 18, description: 'Taxi' },
        { id: '800:2', amount: 40, vat: null, description: 'June expenses' },
      ],
    });
  });

  it('knows whose a line is by the trip or the name on it, and otherwise leaves it out', () => {
    const { documents, skipped } = journal([
      { foreignAmount: 100, travelRecordId: '77', entityId: null },
      { foreignAmount: 60, entityId: '502' },
      { foreignAmount: 30, entityId: null },
      owes('501', 100),
      owes('502', 90),
    ]);
    expect(
      documents.map(({ employeeId, expenses }) => [employeeId, expenses.map(({ id }) => id)]),
    ).toEqual([
      ['501', ['800:0']],
      ['502', ['800:1']],
    ]);
    expect(skipped).toEqual([
      expect.objectContaining({ line: 2, reason: 'SEVERAL_EMPLOYEES', documentNumber: 'JE800' }),
    ]);
  });

  it('knows the lines of an entry that Accounter sends by their place', () => {
    const idsOf = (firstLine: number) =>
      journal(
        [{ foreignAmount: 100 }, { foreignAmount: 40 }, owes('501', 140)].map((line, index) => ({
          ...line,
          line: firstLine + index,
          externalId: 'accounter-expenses-example',
        })),
      ).documents[0]!.expenses.map(({ id }) => id);
    expect(idsOf(0)).toEqual(['800:place-1', '800:place-2']);
    expect(idsOf(3)).toEqual(idsOf(0));
  });

  it('is nothing when there is no entry', () => {
    expect(journal([])).toEqual({ documents: [], costs: [], skipped: [] });
  });
});

describe('planCosts', () => {
  const trip = { travelRecordId: '77' };
  const OWN_TRIP = '11111111-2222-4333-8444-555555555555';
  const OTHER_TRIP = '11111111-2222-4333-8444-666666666666';
  const PERSON = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const plan = (
    lines: NetSuitePostedLine[],
    over: Partial<Parameters<typeof planCosts>[1]> = {},
  ) =>
    planCosts(lines, {
      leftOut: new Set(),
      ownTripIds: new Set([OWN_TRIP]),
      excessAccountId: '690',
      ...over,
    });
  const amountsOf = ({ costs }: ReturnType<typeof plan>) =>
    costs.map(({ id, amount }) => [id, amount]);

  it('takes the lines of trips that the company paid, and a credit as money back', () => {
    const { costs, skipped } = plan(
      [
        postedLine({ ...trip, transactionId: '1', foreignAmount: 250, entityName: 'Example Air' }),
        postedLine({ ...trip, transactionId: '2', foreignAmount: -50 }),
        // the same bill's tax, and what it owes
        postedLine({ ...trip, transactionId: '1', line: 1, isTaxLine: true, foreignAmount: 40 }),
        postedLine({ ...trip, transactionId: '1', line: 2, accountType: 'AcctPay' }),
        postedLine({ transactionId: '3', travelRecordId: null }),
        postedLine({ ...trip, transactionId: '4', transactionType: 'ExpRept' }),
        postedLine({ ...trip, transactionId: '5' }),
      ],
      { leftOut: new Set(['5']) },
    );
    expect(skipped).toEqual([]);
    expect(costs.map(({ id, amount, supplier }) => [id, amount, supplier])).toEqual([
      ['1:0', 250, 'Example Air'],
      ['2:0', -50, 'Example Supplies'],
    ]);
  });

  it('knows what another company charged by its account, since its lines get new numbers', () => {
    const start = `accounter-recharge-${OTHER_TRIP}-`;
    const known = `${start}travel-77:account-`;
    const charge = {
      ...trip,
      transactionId: '6',
      transactionType: 'Journal',
      externalId: `${start}${PERSON}`,
    };
    const hotels = { ...charge, accountId: '620' };
    const sentOnce = [
      postedLine({ ...hotels, line: 2, foreignAmount: 300 }),
      postedLine({ ...charge, line: 3, accountId: '630', foreignAmount: 40 }),
    ];
    expect(amountsOf(plan(sentOnce))).toEqual([
      [`${known}620`, 300],
      [`${known}630`, 40],
    ]);
    // Also when somebody voided the entry, and another one came in its place. That one is of another
    // person, when the traveller became another one over there in the meantime.
    for (const externalId of [`${start}${PERSON}-2`, `${start}${PERSON.replaceAll('a', 'b')}`]) {
      const again = { transactionId: '9', externalId };
      const sentAgain = [
        postedLine({ ...hotels, ...again, line: 6, foreignAmount: 250 }),
        postedLine({ ...hotels, ...again, line: 7, foreignAmount: 100.1 }),
        postedLine({ ...charge, ...again, line: 8, accountId: '630', foreignAmount: 40 }),
      ];
      expect(amountsOf(plan(sentAgain)), externalId).toEqual([
        [`${known}620`, 350.1],
        [`${known}630`, 40],
      ]);
    }
  });

  it('keeps what one trip was charged for two travellers apart', () => {
    const charged = (travelRecordId: string, transactionId: string) =>
      postedLine({
        travelRecordId,
        transactionId,
        transactionType: 'Journal',
        externalId: `accounter-recharge-${OTHER_TRIP}-${PERSON}`,
        foreignAmount: 50,
      });
    expect(plan([charged('77', '6'), charged('78', '7')]).costs).toHaveLength(2);
  });

  it('does not count again what is on the account of excess expenses', () => {
    const byHand = { ...trip, transactionId: '6', transactionType: 'Journal' };
    const result = plan([
      postedLine({ ...trip, transactionId: '1', foreignAmount: 1000 }),
      postedLine({ ...byHand, line: 0, accountId: '690', foreignAmount: 150 }),
      postedLine({ ...byHand, line: 1, foreignAmount: -150 }),
    ]);
    expect(amountsOf(result)).toEqual([
      ['1:0', 1000],
      ['6:1', -150],
    ]);
    expect(result.skipped.map(({ id, reason }) => [id, reason])).toEqual([
      ['6:0', 'EXCESS_ALREADY'],
    ]);
  });

  it('takes away what another business moved off the trip as excess, whatever account it has for it', () => {
    const entryFor = (tripId: string) => {
      const entry = {
        ...trip,
        transactionId: '7',
        transactionType: 'Journal',
        externalId: `accounter-excess-${tripId}-${PERSON}`,
      };
      return [
        postedLine({ ...entry, line: 0, accountId: '695', foreignAmount: 80 }),
        postedLine({ ...entry, line: 1, foreignAmount: -80 }),
      ];
    };
    expect(amountsOf(plan(entryFor(OTHER_TRIP)))).toEqual([
      [`accounter-excess-${OTHER_TRIP}-travel-77:account-620`, -80],
    ]);
    // what was moved off a trip that is here, Accounter takes into account by itself
    expect(plan(entryFor(OWN_TRIP))).toEqual({ costs: [], skipped: [] });
  });

  it('knows the excess that another company charged along, whatever account it has for it', () => {
    const charge = {
      ...trip,
      transactionId: '8',
      transactionType: 'Journal',
      externalId: `accounter-recharge-${OTHER_TRIP}-${PERSON}`,
    };
    const lines = [
      postedLine({ ...charge, line: 0, foreignAmount: 400, memo: 'Trip of Dana' }),
      postedLine({
        ...charge,
        line: 1,
        accountId: '695',
        foreignAmount: 100,
        memo: EXCESS_LINE_MEMO,
      }),
    ];
    for (const excessAccountId of ['690', '695', null]) {
      const { costs, skipped } = plan(lines, { excessAccountId });
      expect(costs.map(({ amount }) => amount)).toEqual([400]);
      expect(skipped.map(({ line, reason }) => [line, reason])).toEqual([[1, 'EXCESS_ALREADY']]);
    }
  });

  it('says what it could not take', () => {
    expect(
      plan([
        postedLine({ ...trip, currency: 'THB' }),
        postedLine({ ...trip, line: 1, foreignAmount: 0 }),
      ]).skipped.map(({ reason }) => reason),
    ).toEqual(['UNSUPPORTED_CURRENCY', 'NO_AMOUNT']);
  });
});

describe('isInBank', () => {
  const cost = { amount: 250, currency: Currency.Usd, date: day('2026-06-10') };
  const paid = (amount: string, date: string, currency = 'USD') =>
    isInBank(cost, [{ amount, currency, date }]);

  it('finds the bank or card transaction that paid the cost', () => {
    expect(paid('-250.00', '2026-06-10')).toBe(true);
    expect(paid('-250.00', '2026-06-15')).toBe(true);
    expect(paid('-250.00', '2026-06-16')).toBe(false);
    expect(paid('-250.10', '2026-06-10')).toBe(false);
    expect(paid('-250.00', '2026-06-10', 'EUR')).toBe(false);
    // money that came in did not pay for anything
    expect(paid('250.00', '2026-06-10')).toBe(false);
  });
});

describe('freeName', () => {
  it('puts a number after a name that is taken', () => {
    expect(freeName('DanaE010626', new Set())).toBe('DanaE010626');
    expect(freeName('DanaE010626', new Set(['DanaE010626', 'DanaE010626-2']))).toBe(
      'DanaE010626-3',
    );
  });
});
