import { describe, expect, it } from 'vitest';
import { convertToCSV } from '../download-csv.js';
import {
  groupTrialBalance,
  isYearStart,
  trialBalanceTotals,
  unclassifiedAccountsWithOpening,
} from '../trial-balance-groups.js';
import type { ExtendedBusiness } from '../trial-balance-report-account.js';

const money = (raw: number) => ({ raw, formatted: `₪${raw}` });

function account(
  id: string,
  name: string,
  sortCode: { key: number; name: string },
  movement: { debit: number; credit: number },
  opening?: number,
): ExtendedBusiness {
  const total = movement.credit - movement.debit;
  return {
    business: { id, name, sortCode: { id: `sc-${sortCode.key}`, ...sortCode } },
    debit: money(movement.debit),
    credit: money(movement.credit),
    total: money(total),
    openingBalance: opening == null ? null : money(opening),
    closingBalance: opening == null ? null : money(opening + total),
  } as ExtendedBusiness;
}

const BANKS = { key: 100, name: 'Banks' };
const CUSTOMERS = { key: 110, name: 'Customers' };
const REVENUE = { key: 800, name: 'Revenue' };

// FY: opening bank -400 and customer -400, retained earnings 800 (see the server helper test)
const yearEnd: ExtendedBusiness[] = [
  account('bank', 'Bank "Main"', BANKS, { debit: 550, credit: 0 }, -400),
  account('customer', 'Customer', CUSTOMERS, { debit: 0, credit: 0 }, -400),
  // paid in full during the year: zero balance, but it had movement
  account('customer-2', 'Paid customer', CUSTOMERS, { debit: 300, credit: 300 }, 0),
  account('revenue', 'Revenue', REVENUE, { debit: 0, credit: 550 }, 0),
  // nothing at all
  account('dormant', 'Dormant', CUSTOMERS, { debit: 0, credit: 0 }, 0),
];

const csvOptions = { includeZeroedAccounts: false, includeZeroBalanceWithMovement: true };

describe('trial balance CSV', () => {
  it('writes opening and closing balances, account ids and the prior-years line', () => {
    const csv = convertToCSV(groupTrialBalance(yearEnd, csvOptions), 800);
    expect(csv).toMatchSnapshot();
  });

  it('never prints undefined', () => {
    const csv = convertToCSV(groupTrialBalance(yearEnd, csvOptions), 800);
    expect(csv).not.toContain('undefined');
  });

  it('closes to zero', () => {
    const csv = convertToCSV(groupTrialBalance(yearEnd, csvOptions), 800);
    const totalRow = csv.trim().split('\r\n').at(-1)!.split(',');
    // Sort Code, Account ID, Account Name, Opening, Debit, Credit, Closing
    expect(totalRow[0]).toBe('Report total:');
    expect(totalRow[3]).toBe('');
    expect(totalRow[6]).toBe('');
  });

  it('keeps a zero-balance account with movement, and drops one without', () => {
    const csv = convertToCSV(groupTrialBalance(yearEnd, csvOptions), 800);
    expect(csv).toContain('customer-2');
    expect(csv).not.toContain('dormant');
  });

  it('writes the period movement only without opening balances', () => {
    const movements = yearEnd.map(record => ({
      ...record,
      openingBalance: null,
      closingBalance: null,
    }));
    const csv = convertToCSV(groupTrialBalance(movements, csvOptions));
    expect(csv).toMatchSnapshot();
    expect(csv.split('\r\n')[0]).toBe(
      'Sort Code,Account ID,Account Name,Debit,Credit,Balance (credit positive)',
    );
  });
});

describe('groupTrialBalance on screen', () => {
  it('hides zero-balance accounts unless zeroed accounts are shown', () => {
    const hidden = groupTrialBalance(yearEnd, {
      includeZeroedAccounts: false,
      includeZeroBalanceWithMovement: false,
    });
    expect(hidden[100].sortCodes[110].records.map(r => r.business.id)).toEqual(['customer']);

    const shown = groupTrialBalance(yearEnd, {
      includeZeroedAccounts: true,
      includeZeroBalanceWithMovement: false,
    });
    expect(shown[100].sortCodes[110].records).toHaveLength(3);
  });
});

describe('trial balance totals', () => {
  // opened at -300, collected in full during the year: hidden on screen
  const withSettled: ExtendedBusiness[] = [
    account('bank', 'Bank', BANKS, { debit: 300, credit: 0 }, -500),
    account('settled', 'Settled customer', CUSTOMERS, { debit: 0, credit: 300 }, -300),
  ];

  it('balance with an account that opened with a balance and closed at zero', () => {
    const screen = groupTrialBalance(withSettled, {
      includeZeroedAccounts: false,
      includeZeroBalanceWithMovement: false,
    });
    expect(screen[100].sortCodes[110]).toBeUndefined();

    const totals = trialBalanceTotals(groupTrialBalance(withSettled, csvOptions), 800);
    expect(totals.opening).toBe(0);
    expect(totals.totalDebit).toBe(totals.totalCredit);
    expect(totals.sum).toBe(0);
  });
});

describe('opening balances mode', () => {
  it('is on only for a from date that opens a year', () => {
    expect(isYearStart('2025-01-01')).toBe(true);
    expect(isYearStart('2025-04-01')).toBe(false);
    expect(isYearStart('2025-01-31')).toBe(false);
    expect(isYearStart(undefined)).toBe(false);
  });

  it('lists the accounts with no sort code that open with a balance', () => {
    const noSortCode = (id: string, opening: number | undefined): ExtendedBusiness => {
      const record = account(id, id, BANKS, { debit: 0, credit: 0 }, opening);
      return { ...record, business: { ...record.business, sortCode: null } };
    };
    const records = [
      ...yearEnd,
      noSortCode('carried', 250),
      noSortCode('no-opening', 0),
      noSortCode('movement-only', undefined),
    ];
    expect(unclassifiedAccountsWithOpening(records).map(r => r.business.id)).toEqual(['carried']);
  });
});
