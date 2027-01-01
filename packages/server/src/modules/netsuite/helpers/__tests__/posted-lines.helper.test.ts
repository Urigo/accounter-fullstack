import { describe, expect, it } from 'vitest';
import {
  costsByAccount,
  countsFor,
  entriesOfTripQuery,
  isCostLine,
  linesOfTravelRecordsQuery,
  paidOn,
  toPostedLine,
  toTransactionStates,
  transactionsByExternalIdQuery,
} from '../posted-lines.helper.js';
import { postedLine } from './posted-line.fixture.js';

describe('toPostedLine', () => {
  const row = {
    transaction: '700',
    line: '2',
    type: 'VendBill',
    typename: 'Bill',
    tranid: 'BILL700',
    trandate: '2026-06-10',
    status: 'Bill : Open',
    entity: null,
    entityname: null,
    headerentity: '40',
    headerentityname: 'Example Air',
    account: '620',
    acctnumber: '7010',
    accountname: '7010 Travel: Flights',
    accttype: 'Expense',
    travel: '77',
    debit: '250.5',
    foreignamount: '250.5',
    tax1amt: null,
    currency: 'USD',
    exchangerate: '3.5',
    taxline: 'F',
    subsidiary: '3',
    subsidiaryname: 'Example Ltd',
  };

  it('has the vendor of the bill when the line names nobody, and the name of its account', () => {
    expect(toPostedLine(row)).toMatchObject({
      id: '700:2',
      status: 'Open',
      entityId: '40',
      entityName: 'Example Air',
      accountNumber: '7010',
      accountName: 'Travel: Flights',
      travelRecordId: '77',
      debit: 250.5,
      credit: 0,
      taxAmount: 0,
      isTaxLine: false,
    });
  });

  it('keeps a name that is only a number', () => {
    expect(toPostedLine({ ...row, accountname: '7010' }).accountName).toBe('7010');
    expect(toPostedLine({ ...row, accountname: null, acctnumber: null }).accountName).toBe('620');
  });
});

describe('isCostLine', () => {
  it('leaves out the tax, and the accounts a cost is paid from', () => {
    expect(isCostLine(postedLine())).toBe(true);
    expect(isCostLine(postedLine({ accountType: 'OthCurrAsset' }))).toBe(true);
    expect(isCostLine(postedLine({ isTaxLine: true }))).toBe(false);
    for (const accountType of ['AcctPay', 'AcctRec', 'Bank', 'CredCard']) {
      expect(isCostLine(postedLine({ accountType })), accountType).toBe(false);
    }
  });
});

describe('costsByAccount', () => {
  it('adds up each account, less what came back, without tax and what was paid from', () => {
    expect(
      costsByAccount([
        postedLine({ accountId: '620', debit: 100.1 }),
        postedLine({ accountId: '630', debit: 30 }),
        postedLine({ accountId: '620', debit: 50.2 }),
        postedLine({ accountId: '620', credit: 20 }),
        postedLine({ accountId: '800', debit: 17, isTaxLine: true }),
        postedLine({ accountId: '210', accountType: 'AcctPay', credit: 180.3 }),
      ]),
    ).toEqual([
      { accountId: '620', amount: 130.3 },
      { accountId: '630', amount: 30 },
    ]);
  });

  it('leaves out an account where it comes to nothing', () => {
    expect(
      costsByAccount([
        postedLine({ accountId: '620', debit: 0.3 }),
        postedLine({ accountId: '620', credit: 0.1 }),
        postedLine({ accountId: '620', credit: 0.2 }),
      ]),
    ).toEqual([]);
  });
});

describe('the state of a transaction', () => {
  const row = {
    id: '9001',
    tranid: 'EXP9001',
    status: 'Expense Report : Approved by Accounting',
    posting: 'T',
    voided: 'F',
    trandate: '2026-06-30',
    duedate: '2026-07-09',
    closedate: null,
    currency: 'ILS',
    entity: '501',
    total: '500',
    unpaid: '200',
    lastpaidon: null,
  };
  const stateOf = (...rows: Array<Partial<Record<keyof typeof row, string | null>>>) =>
    toTransactionStates(rows.map(over => ({ ...row, ...over }))).get('9001')!;

  it('has what is open for each person it owes', () => {
    const state = stateOf({}, { entity: '502', total: '80', unpaid: '0' });
    expect(state).toMatchObject({
      number: 'EXP9001',
      status: 'Approved by Accounting',
      isPosted: true,
      isVoided: false,
      dueDate: '2026-07-09',
    });
    expect(Object.fromEntries(state.balances)).toEqual({
      501: { total: 500, open: 200, lastPaidOn: null },
      502: { total: 80, open: 0, lastPaidOn: null },
    });
  });

  it('owes everything while NetSuite does not say how much is unpaid', () => {
    expect(stateOf({ unpaid: null }).balances.get('501')).toMatchObject({ total: 500, open: 500 });
    expect(paidOn(stateOf({ unpaid: null }), '501')).toBeNull();
  });

  it('is paid for a person once nothing is open for them', () => {
    expect(paidOn(stateOf({}), '501')).toBeNull();
    expect(paidOn(stateOf({ unpaid: '0', closedate: '2026-07-09' }), '501')).toBe('2026-07-09');
    // one person was paid while the entry still owes another
    const paidOne = { entity: '502', unpaid: '0', lastpaidon: '2026-07-02' };
    expect(paidOn(stateOf({}, paidOne), '502')).toBe('2026-07-02');
    expect(paidOn(stateOf({ closedate: '2026-07-09' }, paidOne), '502')).toBe('2026-07-02');
    expect(paidOn(stateOf({}, { ...paidOne, lastpaidon: null }), '502')).toBe('2026-06-30');
    expect(paidOn(stateOf({ unpaid: '0' }), '999')).toBeNull();
  });

  it('is not paid when it is not in the books, or owes nothing at all', () => {
    expect(paidOn(stateOf({ unpaid: '0', posting: 'F' }), '501')).toBeNull();
    expect(paidOn(stateOf({ unpaid: '0', voided: 'T' }), '501')).toBeNull();
    expect(paidOn(stateOf({ unpaid: '0', total: '0' }), '501')).toBeNull();
    expect(paidOn(stateOf({ unpaid: null, total: null }), '501')).toBeNull();
  });
});

describe('countsFor', () => {
  const TRIP = '11111111-2222-4333-8444-555555555555';
  const waiting = (externalId: string | null) => postedLine({ isPosted: false, externalId });

  it('takes what waits for approval only when it moves the costs of the trip itself', () => {
    expect(countsFor(TRIP, postedLine())).toBe(true);
    expect(countsFor(null, postedLine())).toBe(true);
    for (const purpose of ['excess', 'recharge']) {
      const line = waiting(`accounter-${purpose}-${TRIP}-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee`);
      expect(countsFor(TRIP, line)).toBe(true);
      expect(countsFor('11111111-2222-4333-8444-666666666666', line)).toBe(false);
      expect(countsFor(null, line)).toBe(false);
    }
    expect(countsFor(TRIP, waiting(null))).toBe(false);
    expect(countsFor(null, waiting(null))).toBe(false);
  });
});

describe('transactionsByExternalIdQuery', () => {
  it('takes only ids that Accounter could have made', () => {
    expect(transactionsByExternalIdQuery(['accounter-pay-1', 'accounter-pay-2'])).toContain(
      "IN ('accounter-pay-1', 'accounter-pay-2')",
    );
    expect(() => transactionsByExternalIdQuery(["x' OR '1' = '1"])).toThrow(/only letters/);
    expect(() => transactionsByExternalIdQuery([])).toThrow(/only letters/);
  });
});

describe('linesOfTravelRecordsQuery', () => {
  it('has the entries of Accounter also while they wait for approval, and nobody else’s', () => {
    const query = linesOfTravelRecordsQuery(['7']);
    expect(query).toContain("tal.posting = 'T'");
    expect(query).toContain("t.status = 'A'");
    expect(query).toContain("t.externalid LIKE 'accounter-excess-%'");
    expect(query).toContain("t.externalid LIKE 'accounter-recharge-%'");
  });
});

describe('entriesOfTripQuery', () => {
  it('takes only the id of a trip', () => {
    const query = entriesOfTripQuery('11111111-2222-4333-8444-555555555555');
    expect(query).toContain("LIKE 'accounter-excess-11111111-2222-4333-8444-555555555555-%'");
    expect(query).toContain("LIKE 'accounter-recharge-11111111-2222-4333-8444-555555555555-%'");
    for (const id of ['', "x' OR '1' = '1", '%', 'accounter']) {
      expect(() => entriesOfTripQuery(id), id).toThrow(/hexadecimal/);
    }
  });
});
