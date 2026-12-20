import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { ownedAccountKey } from '../../helpers/security-account.helper.js';
import type { BankBalanceRow } from '../../helpers/security-bank-balance.helper.js';
import { ForeignSecuritiesProvider } from '../../providers/foreign-securities.provider.js';
import { SecurityBankBalancesProvider } from '../../providers/security-bank-balances.provider.js';
import type { SecurityBankBalanceProto, SecurityPositionWithIdProto } from '../../types.js';
import { securityBankBalancesResolvers } from '../security-bank-balances.resolver.js';

// Made-up values only, never taken from a real bank response.
const OWNER_ID = 'owner';
/** Another business in the same read scope, with an account of the same numbers as MAIN. */
const OTHER_OWNER_ID = 'other-owner';
const FUND = 'business-fund';
const MAIN = { bankNumber: 12, branchNumber: 999, accountNumber: 900_001 };
const KIDS = { bankNumber: 12, branchNumber: 998, accountNumber: 900_002 };
/** Scraped, but its latest scrape did not list the fund the account traded in. */
const SOLD = { bankNumber: 12, branchNumber: 999, accountNumber: 900_003 };
/** Traded in, never scraped. */
const UNSCRAPED = { bankNumber: 12, branchNumber: 999, accountNumber: 900_004 };

const date = (value: string) => value as TimelessDateString;

function row(overrides: Partial<BankBalanceRow> = {}): BankBalanceRow {
  return {
    owner_id: OWNER_ID,
    bank_number: MAIN.bankNumber,
    branch_number: MAIN.branchNumber,
    account_number: MAIN.accountNumber,
    security_key: '99000001',
    as_of_date: date('2026-03-10'),
    scraped_at: new Date('2026-03-10T13:00:00Z'),
    units: '10',
    morning_units: '10',
    last_rate: '100',
    average_price: '90',
    value: '1000',
    value_ils: '3600',
    average_price_value: '900',
    currency_code: 'USD',
    listed: true,
    ...overrides,
  };
}

const rows = [
  row(),
  row({
    branch_number: KIDS.branchNumber,
    account_number: KIDS.accountNumber,
    units: '3',
    morning_units: '3',
    currency_code: 'ZZZ',
  }),
];

const execution = (
  id: string,
  account: typeof MAIN,
  nv: string,
  tradeType = 'קניה',
  tradeDate = '2026-01-05',
) =>
  ({
    id,
    owner_id: OWNER_ID,
    bank_number: account.bankNumber,
    branch_number: account.branchNumber,
    account_number: account.accountNumber,
    trade_date: tradeDate,
    trade_type: tradeType,
    nv,
    net_value_trade_currency: '-1000.00',
    trade_currency: 'דולר ארה"ב',
  }) as unknown as SecurityPositionWithIdProto['executions'][number];

function position(
  includesAccount: SecurityPositionWithIdProto['includesAccount'] = () => true,
): SecurityPositionWithIdProto {
  return {
    id: FUND,
    quantity: 13,
    averageCost: null,
    totalBought: 0,
    totalSold: 0,
    currency: null,
    historyStartDate: null,
    lastExecutionDate: null,
    // The kids' account is missing an execution: the bank holds 3 there, the executions 2.
    executions: [
      execution('main-buy', MAIN, '10'),
      execution('kids-buy', KIDS, '2'),
      execution('sold-buy', SOLD, '7'),
      execution('sold-sell', SOLD, '7', 'מכירה', '2026-03-01'),
      execution('unscraped-buy', UNSCRAPED, '1'),
    ],
    history: [],
    includesAccount,
  };
}

const injector = {
  get: (token: unknown) => {
    if (token === SecurityBankBalancesProvider) {
      return {
        latestBalancesByBusinessIdLoader: {
          load: async (id: string) => ({
            rows: id === FUND ? rows : [],
            accountLatestDates: new Map([
              [ownedAccountKey(OWNER_ID, MAIN), date('2026-03-10')],
              [ownedAccountKey(OWNER_ID, KIDS), date('2026-03-10')],
              [ownedAccountKey(OWNER_ID, SOLD), date('2026-03-10')],
            ]),
          }),
        },
      };
    }
    if (token === ForeignSecuritiesProvider) {
      return {
        getFinancialAccountIdsByOwnedTuple: async () =>
          new Map([
            [ownedAccountKey(OWNER_ID, MAIN), 'account-main'],
            [ownedAccountKey(OTHER_OWNER_ID, MAIN), 'account-main-of-other-owner'],
          ]),
      };
    }
    throw new Error(`Unexpected provider token: ${String(token)}`);
  },
} as unknown as Injector;

type FieldResolver<Parent, Result> = (
  parent: Parent,
  args: object,
  context: { injector: Injector },
) => Result | Promise<Result>;

const positionFields = securityBankBalancesResolvers.SecurityPosition as unknown as {
  bankBalances: FieldResolver<SecurityPositionWithIdProto, SecurityBankBalanceProto[]>;
  bankUnitsMatch: FieldResolver<SecurityPositionWithIdProto, boolean | null>;
};
const balanceFields = securityBankBalancesResolvers.SecurityBankBalance as unknown as {
  value: FieldResolver<SecurityBankBalanceProto, { raw: number; currency: string } | null>;
  valueIls: FieldResolver<SecurityBankBalanceProto, { raw: number; currency: string } | null>;
};

describe('SecurityPosition.bankBalances', () => {
  it('compares each account with its own executions', async () => {
    const balances = await positionFields.bankBalances(position(), {}, { injector });

    expect(
      balances.map(balance => [
        balance.account.accountNumber,
        balance.units,
        balance.derivedQuantity,
        balance.unitsMatch,
        balance.financialAccountId,
      ]),
    ).toEqual([
      [KIDS.accountNumber, 3, 2, false, null],
      [MAIN.accountNumber, 10, 10, true, 'account-main'],
      [SOLD.accountNumber, 0, 0, true, null],
    ]);
    expect(new Set(balances.map(balance => balance.id)).size).toBe(3);
  });

  it("links a balance to its own owner's account, not another owner's with the same numbers", async () => {
    const balances = await positionFields.bankBalances(position(), {}, { injector });
    const main = balances.find(balance => balance.account.accountNumber === MAIN.accountNumber);

    expect(main?.financialAccountId).toBe('account-main');
  });

  it("leaves another owner's executions in an account of the same numbers out of the comparison", async () => {
    const mixed = position();
    mixed.executions = [
      ...mixed.executions,
      {
        ...execution('other-owner-buy', MAIN, '5'),
        owner_id: OTHER_OWNER_ID,
      } as SecurityPositionWithIdProto['executions'][number],
    ];
    const balances = await positionFields.bankBalances(mixed, {}, { injector });
    const main = balances.find(balance => balance.account.accountNumber === MAIN.accountNumber);

    expect(main).toMatchObject({ derivedQuantity: 10, unitsMatch: true });
  });

  it('reports a scraped account the security was traded in but not listed in as held at zero', async () => {
    const balances = await positionFields.bankBalances(position(), {}, { injector });
    const sold = balances.find(balance => balance.account.accountNumber === SOLD.accountNumber);

    expect(sold).toMatchObject({ listed: false, units: 0, asOfDate: '2026-03-10' });
    // Traded in, but never scraped: the bank said nothing about it.
    expect(
      balances.some(balance => balance.account.accountNumber === UNSCRAPED.accountNumber),
    ).toBe(false);
  });

  it('keeps only the account the position was narrowed to', async () => {
    const balances = await positionFields.bankBalances(
      position(account => account.accountNumber === MAIN.accountNumber),
      {},
      { injector },
    );

    expect(balances.map(balance => balance.account.accountNumber)).toEqual([MAIN.accountNumber]);
    expect(
      await positionFields.bankUnitsMatch(
        position(account => account.accountNumber === MAIN.accountNumber),
        {},
        { injector },
      ),
    ).toBe(true);
  });

  it('is false overall when any account disagrees', async () => {
    expect(await positionFields.bankUnitsMatch(position(), {}, { injector })).toBe(false);
  });

  it('is empty, and the overall match null, when the bank reported nothing', async () => {
    const other = { ...position(), id: 'business-other', executions: [] };
    expect(await positionFields.bankBalances(other, {}, { injector })).toEqual([]);
    expect(await positionFields.bankUnitsMatch(other, {}, { injector })).toBeNull();
  });

  it('reports each scraped account as unlisted when the bank listed the security nowhere', async () => {
    const keyedWithoutRows = { ...position(), id: 'business-without-rows' };
    const balances = await positionFields.bankBalances(keyedWithoutRows, {}, { injector });
    expect(balances.map(balance => [balance.account.accountNumber, balance.listed])).toEqual([
      [KIDS.accountNumber, false],
      [MAIN.accountNumber, false],
      [SOLD.accountNumber, false],
    ]);
  });
});

describe('SecurityBankBalance amounts', () => {
  it('reports a value in a known currency, and null for an unknown one', async () => {
    const [kids, main] = await positionFields.bankBalances(position(), {}, { injector });

    expect(await balanceFields.value(main, {}, { injector })).toMatchObject({
      raw: 1000,
      currency: 'USD',
    });
    expect(await balanceFields.value(kids, {}, { injector })).toBeNull();
    expect(await balanceFields.valueIls(kids, {}, { injector })).toMatchObject({
      raw: 3600,
      currency: 'ILS',
    });
  });
});
